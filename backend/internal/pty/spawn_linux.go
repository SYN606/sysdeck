//go:build linux

package pty

import (
	"fmt"
	"os"
	"os/exec"
	"syscall"

	"github.com/creack/pty"
	"github.com/user/sysdeck/internal/auth"
)

// Session wraps a running Linux PTY and its child shell process.
type Session struct {
	PTY *os.File
	Cmd *exec.Cmd
}

// StartUserShell launches an interactive login shell inside a PTY as the authenticated Linux user.
func StartUserShell(user auth.UserIdentity, rows, cols uint16) (*Session, error) {
	shell := user.Shell
	if shell == "" {
		shell = "/bin/bash"
	}

	cmd := exec.Command(shell, "-l")
	cmd.Dir = user.HomeDir
	cmd.Env = []string{
		"TERM=xterm-256color",
		"HOME=" + user.HomeDir,
		"USER=" + user.Username,
		"LOGNAME=" + user.Username,
		"SHELL=" + shell,
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
	}

	// Drop privileges to the logged-in user when the daemon runs as root.
	if os.Geteuid() == 0 && user.UID != 0 {
		cmd.SysProcAttr = &syscall.SysProcAttr{
			Credential: &syscall.Credential{
				Uid: user.UID,
				Gid: user.GID,
			},
		}
	}

	ptmx, err := pty.StartWithSize(cmd, &pty.Winsize{
		Rows: rows,
		Cols: cols,
	})
	if err != nil {
		return nil, fmt.Errorf("start pty: %w", err)
	}

	return &Session{PTY: ptmx, Cmd: cmd}, nil
}

// Resize updates the PTY window dimensions.
func (s *Session) Resize(rows, cols uint16) error {
	return pty.Setsize(s.PTY, &pty.Winsize{Rows: rows, Cols: cols})
}

// Close terminates the shell process and closes the PTY file descriptor.
func (s *Session) Close() {
	if s.PTY != nil {
		_ = s.PTY.Close()
	}
	if s.Cmd != nil && s.Cmd.Process != nil {
		_ = s.Cmd.Process.Kill()
		_, _ = s.Cmd.Process.Wait()
	}
}
