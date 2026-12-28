//go:build linux

package pty

import (
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"strconv"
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
func StartUserShell(u auth.UserIdentity, rows, cols uint16) (*Session, error) {
	shell := u.Shell
	if shell == "" {
		shell = "/bin/bash"
	}

	cmd := exec.Command(shell, "-l")
	cmd.Dir = u.HomeDir
	cmd.Env = []string{
		"TERM=xterm-256color",
		"HOME=" + u.HomeDir,
		"USER=" + u.Username,
		"LOGNAME=" + u.Username,
		"SHELL=" + shell,
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
	}

	// Drop privileges (including supplementary groups) to the logged-in user when running as root.
	if os.Geteuid() == 0 && u.UID != 0 {
		var suppGroups []uint32
		if usr, err := user.Lookup(u.Username); err == nil {
			if ids, err := usr.GroupIds(); err == nil {
				for _, idStr := range ids {
					if gid, err := strconv.ParseUint(idStr, 10, 32); err == nil {
						suppGroups = append(suppGroups, uint32(gid))
					}
				}
			}
		}
		cmd.SysProcAttr = &syscall.SysProcAttr{
			Credential: &syscall.Credential{
				Uid:    u.UID,
				Gid:    u.GID,
				Groups: suppGroups,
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
