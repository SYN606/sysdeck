//go:build !linux

package pty

import (
	"errors"
	"os"
	"os/exec"

	"github.com/user/sysdeck/internal/auth"
)

type Session struct {
	PTY *os.File
	Cmd *exec.Cmd
}

func StartUserShell(user auth.UserIdentity, rows, cols uint16) (*Session, error) {
	return nil, errors.New("PTY shell is only supported on Linux")
}

func (s *Session) Resize(rows, cols uint16) error { return nil }
func (s *Session) Close()                          {}
