package pty

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"syscall"

	"github.com/gorilla/websocket"
	"github.com/user/sysdeck/internal/auth"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  4096,
	WriteBufferSize: 4096,
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true
		}
		u, err := url.Parse(origin)
		if err != nil {
			return false
		}
		return strings.EqualFold(u.Host, r.Host)
	},
}

type controlMsg struct {
	Type string `json:"type"`
	Cols uint16 `json:"cols"`
	Rows uint16 `json:"rows"`
}

// HandleWebSocket upgrades the request and bridges a per-user PTY to the WebSocket.
func HandleWebSocket(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("pty ws upgrade failed: %v", err)
		return
	}
	defer conn.Close()

	sess, err := StartUserShell(user, 24, 80)
	if err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte("Failed to start shell: "+err.Error()+"\r\n"))
		return
	}
	defer sess.Close()

	var wsMu sync.Mutex
	writeWS := func(msgType int, data []byte) error {
		wsMu.Lock()
		defer wsMu.Unlock()
		return conn.WriteMessage(msgType, data)
	}

	// PTY -> WebSocket
	done := make(chan struct{})
	go func() {
		defer close(done)
		buf := make([]byte, 4096)
		for {
			n, err := sess.PTY.Read(buf)
			if n > 0 {
				if wErr := writeWS(websocket.BinaryMessage, buf[:n]); wErr != nil {
					return
				}
			}
			if err != nil {
				// On Linux PTYs, EIO (input/output error) on /dev/ptmx is normal EOF when the shell exits.
				if !errors.Is(err, io.EOF) && !errors.Is(err, syscall.EIO) && !errors.Is(err, os.ErrClosed) {
					log.Printf("pty read error for %s: %v", user.Username, err)
				}
				return
			}
		}
	}()

	// WebSocket -> PTY
	go func() {
		for {
			msgType, payload, err := conn.ReadMessage()
			if err != nil {
				sess.Close()
				return
			}

			if msgType == websocket.TextMessage {
				var ctrl controlMsg
				if json.Unmarshal(payload, &ctrl) == nil && ctrl.Type == "resize" {
					if ctrl.Rows > 0 && ctrl.Cols > 0 {
						_ = sess.Resize(ctrl.Rows, ctrl.Cols)
					}
					continue
				}
			}

			if _, err := sess.PTY.Write(payload); err != nil {
				return
			}
		}
	}()

	<-done
}
