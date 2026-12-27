//go:build linux

package auth

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"os/user"
	"strconv"
	"strings"

	"github.com/msteinert/pam"
)

// AuthenticatePAM verifies credentials against Linux PAM and resolves the user's POSIX identity.
func AuthenticatePAM(service, username, password string) (*UserIdentity, error) {
	if username == "" || password == "" {
		return nil, errors.New("username and password are required")
	}

	tx, err := pam.StartFunc(service, username, func(s pam.Style, msg string) (string, error) {
		switch s {
		case pam.PromptEchoOff, pam.PromptEchoOn:
			return password, nil
		case pam.ErrorMsg, pam.TextInfo:
			return "", nil
		default:
			return "", fmt.Errorf("unsupported PAM prompt style: %v", s)
		}
	})
	if err != nil {
		return nil, fmt.Errorf("pam start: %w", err)
	}

	if err := tx.Authenticate(0); err != nil {
		return nil, fmt.Errorf("authentication failed: %w", err)
	}
	if err := tx.AcctMgmt(0); err != nil {
		return nil, fmt.Errorf("account check failed: %w", err)
	}

	return lookupPOSIXUser(username)
}

func lookupPOSIXUser(username string) (*UserIdentity, error) {
	u, err := user.Lookup(username)
	if err != nil {
		return nil, fmt.Errorf("lookup user %q: %w", username, err)
	}
	uid, err := strconv.ParseUint(u.Uid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("parse uid: %w", err)
	}
	gid, err := strconv.ParseUint(u.Gid, 10, 32)
	if err != nil {
		return nil, fmt.Errorf("parse gid: %w", err)
	}

	return &UserIdentity{
		Username: u.Username,
		UID:      uint32(uid),
		GID:      uint32(gid),
		HomeDir:  u.HomeDir,
		Shell:    resolveUserShell(u.Username),
	}, nil
}

func resolveUserShell(username string) string {
	f, err := os.Open("/etc/passwd")
	if err != nil {
		return "/bin/bash"
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Split(line, ":")
		if len(fields) >= 7 && fields[0] == username && fields[6] != "" {
			return fields[6]
		}
	}
	return "/bin/bash"
}
