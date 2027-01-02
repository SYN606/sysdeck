package files

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

type hlsSession struct {
	id         string
	owner      string
	dir        string
	cancel     context.CancelFunc
	lastAccess time.Time
}

var (
	hlsMu       sync.Mutex
	hlsSessions = make(map[string]*hlsSession)
	hlsOnce     sync.Once
	hlsIDRe     = regexp.MustCompile(`^[a-f0-9]{16,32}$`)
	hlsSegRe    = regexp.MustCompile(`^seg_[0-9]{4}\.ts$`)
)

func startHLSReaper() {
	hlsOnce.Do(func() {
		// Sweep orphaned transcode directories from any prior unclean shutdown, skipping active sessions.
		hlsRoot := filepath.Join(os.TempDir(), "sysdeck-hls")
		if entries, err := os.ReadDir(hlsRoot); err == nil {
			hlsMu.Lock()
			for _, e := range entries {
				if e.IsDir() && hlsSessions[e.Name()] == nil {
					_ = os.RemoveAll(filepath.Join(hlsRoot, e.Name()))
				}
			}
			hlsMu.Unlock()
		}
		go func() {
			ticker := time.NewTicker(30 * time.Second)
			defer ticker.Stop()
			for range ticker.C {
				now := time.Now()
				var expired []*hlsSession
				hlsMu.Lock()
				for id, s := range hlsSessions {
					if now.Sub(s.lastAccess) > 2*time.Minute {
						expired = append(expired, s)
						delete(hlsSessions, id)
					}
				}
				hlsMu.Unlock()
				for _, s := range expired {
					s.cancel()
					_ = os.RemoveAll(s.dir)
				}
			}
		}()
	})
}

func detectMediaCapabilities(ctx context.Context) (bool, string) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		return false, "none"
	}
	out, err := cmdexec.Output(ctx, 4*time.Second, "ffmpeg", "-hide_banner", "-encoders")
	if err != nil {
		return true, "software"
	}
	encs := string(out)
	if _, err := os.Stat("/dev/dri/renderD128"); err == nil && strings.Contains(encs, "h264_vaapi") {
		return true, "vaapi"
	}
	if strings.Contains(encs, "h264_nvenc") {
		return true, "nvenc"
	}
	if strings.Contains(encs, "h264_qsv") {
		return true, "qsv"
	}
	return true, "software"
}

// HandleMediaCapabilities reports whether ffmpeg and GPU hardware acceleration are available.
func HandleMediaCapabilities(w http.ResponseWriter, r *http.Request) {
	hasFFmpeg, hw := detectMediaCapabilities(r.Context())
	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"ffmpeg":   hasFFmpeg,
		"hw_accel": hw,
	})
}

// HandleMediaHLSStart launches a bounded ffmpeg HLS transcode session for a media file.
func HandleMediaHLSStart(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var req struct {
		Path    string `json:"path"`
		Quality string `json:"quality"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || strings.TrimSpace(req.Path) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}

	cleanPath := filepath.Clean(req.Path)
	if err := ensureReadAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}
	info, err := os.Stat(cleanPath)
	if err != nil || info.IsDir() {
		http.Error(w, "not a playable media file", http.StatusBadRequest)
		return
	}

	hasFFmpeg, hw := detectMediaCapabilities(r.Context())
	if !hasFFmpeg {
		http.Error(w, "ffmpeg is not installed on this server", http.StatusNotImplemented)
		return
	}

	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		http.Error(w, "failed to allocate session", http.StatusInternalServerError)
		return
	}
	id := hex.EncodeToString(buf)

	dir := filepath.Join(os.TempDir(), "sysdeck-hls", id)
	if err := os.MkdirAll(dir, 0700); err != nil {
		http.Error(w, "failed to create transcode directory", http.StatusInternalServerError)
		return
	}

	args := buildFFmpegHLSArgs(cleanPath, dir, req.Quality, hw)
	ctx, cancel := context.WithCancel(context.Background())

	var cmd *exec.Cmd
	if _, niceErr := exec.LookPath("nice"); niceErr == nil {
		niceArgs := append([]string{"-n", "10", "ffmpeg"}, args...)
		cmd = exec.CommandContext(ctx, "nice", niceArgs...)
	} else {
		cmd = exec.CommandContext(ctx, "ffmpeg", args...)
	}

	if err := cmd.Start(); err != nil {
		cancel()
		_ = os.RemoveAll(dir)
		http.Error(w, "failed to start transcoder: "+err.Error(), http.StatusInternalServerError)
		return
	}

	go func() {
		_ = cmd.Wait()
	}()

	sess := &hlsSession{
		id:         id,
		owner:      user.Username,
		dir:        dir,
		cancel:     cancel,
		lastAccess: time.Now(),
	}

	startHLSReaper()
	// Ensure at most one active HLS transcoder runs per user to prevent CPU/memory spikes.
	var prevSessions []*hlsSession
	hlsMu.Lock()
	for prevID, existing := range hlsSessions {
		if existing.owner == user.Username {
			prevSessions = append(prevSessions, existing)
			delete(hlsSessions, prevID)
		}
	}
	hlsSessions[id] = sess
	hlsMu.Unlock()
	for _, old := range prevSessions {
		old.cancel()
		_ = os.RemoveAll(old.dir)
	}

	playlistPath := filepath.Join(dir, "index.m3u8")
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		if data, err := os.ReadFile(playlistPath); err == nil && strings.Contains(string(data), "seg_0000.ts") {
			break
		}
		time.Sleep(150 * time.Millisecond)
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"id":       id,
		"hw_accel": hw,
		"playlist": "/api/files/media/hls/" + id + "/index.m3u8",
	})
}

func buildFFmpegHLSArgs(inputPath, outDir, quality, hw string) []string {
	maxHeight := 720
	videoBitrate := "2500k"
	if quality == "480p" {
		maxHeight = 480
		videoBitrate = "1200k"
	}

	var args []string
	args = append(args, "-hide_banner", "-loglevel", "error", "-y")

	if quality == "audio" {
		args = append(args,
			"-i", inputPath,
			"-vn",
			"-c:a", "aac", "-b:a", "192k", "-ac", "2",
		)
	} else {
		switch hw {
		case "vaapi":
			args = append(args,
				"-hwaccel", "vaapi",
				"-hwaccel_device", "/dev/dri/renderD128",
				"-hwaccel_output_format", "vaapi",
				"-i", inputPath,
				"-vf", "scale_vaapi=w=-2:h='min(ih,"+itoa(maxHeight)+")'",
				"-c:v", "h264_vaapi", "-b:v", videoBitrate,
			)
		case "nvenc":
			args = append(args,
				"-i", inputPath,
				"-vf", "scale=-2:'min(ih,"+itoa(maxHeight)+")'",
				"-c:v", "h264_nvenc", "-preset", "p4", "-b:v", videoBitrate,
			)
		case "qsv":
			args = append(args,
				"-i", inputPath,
				"-vf", "scale=-2:'min(ih,"+itoa(maxHeight)+")'",
				"-c:v", "h264_qsv", "-b:v", videoBitrate,
			)
		default:
			// Cap threads, disable heavy B-frame lookahead, and bound mux queue for stable low CPU/RAM.
			args = append(args,
				"-threads", "2",
				"-i", inputPath,
				"-vf", "scale=-2:'min(ih,"+itoa(maxHeight)+")'",
				"-c:v", "libx264", "-preset", "superfast", "-tune", "zerolatency", "-crf", "24",
				"-maxrate", videoBitrate, "-bufsize", "3000k", "-max_muxing_queue_size", "512",
			)
		}
		args = append(args, "-c:a", "aac", "-b:a", "160k", "-ac", "2")
	}

	args = append(args,
		"-f", "hls",
		"-hls_time", "4",
		"-hls_list_size", "0",
		"-hls_flags", "temp_file",
		"-hls_segment_filename", filepath.Join(outDir, "seg_%04d.ts"),
		filepath.Join(outDir, "index.m3u8"),
	)
	return args
}

func itoa(n int) string {
	if n == 480 {
		return "480"
	}
	return "720"
}

// HandleMediaHLSFile serves an active HLS playlist or transport stream segment.
func HandleMediaHLSFile(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	id := r.PathValue("id")
	file := r.PathValue("file")
	if !hlsIDRe.MatchString(id) || (file != "index.m3u8" && !hlsSegRe.MatchString(file)) {
		http.Error(w, "invalid media segment", http.StatusBadRequest)
		return
	}

	hlsMu.Lock()
	sess, exists := hlsSessions[id]
	if exists && sess.owner == user.Username {
		sess.lastAccess = time.Now()
	}
	hlsMu.Unlock()

	if !exists || sess.owner != user.Username {
		http.Error(w, "media session not found", http.StatusNotFound)
		return
	}

	if file == "index.m3u8" {
		w.Header().Set("Content-Type", "application/vnd.apple.mpegurl")
		w.Header().Set("Cache-Control", "no-store")
	} else {
		w.Header().Set("Content-Type", "video/mp2t")
	}
	http.ServeFile(w, r, filepath.Join(sess.dir, file))
}

// HandleMediaHLSStop terminates an active HLS transcode session and cleans up its temp files.
func HandleMediaHLSStop(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	id := r.PathValue("id")
	if !hlsIDRe.MatchString(id) {
		http.Error(w, "invalid session id", http.StatusBadRequest)
		return
	}

	hlsMu.Lock()
	sess, exists := hlsSessions[id]
	if exists && sess.owner == user.Username {
		delete(hlsSessions, id)
	} else {
		sess = nil
	}
	hlsMu.Unlock()

	if sess != nil {
		sess.cancel()
		_ = os.RemoveAll(sess.dir)
	}
	w.WriteHeader(http.StatusNoContent)
}
