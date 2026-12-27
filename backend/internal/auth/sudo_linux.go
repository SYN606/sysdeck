//go:build linux

package auth

import (
	"bytes"
	"errors"
	"os"
	"os/exec"
	"os/user"
	"slices"
)

// CanElevate checks whether the user is root or belongs to a sudo-capable group.
func CanElevate(username string) bool {
	u, err := user.Lookup(username)
	if err != nil {
		return false
	}
	if u.Uid == "0" {
		return true
	}
	gids, err := u.GroupIds()
	if err != nil {
		return false
	}
	for _, gid := range gids {
		g, err := user.LookupGroupId(gid)
		if err != nil {
			continue
		}
		if slices.Contains([]string{"sudo", "wheel", "admin"}, g.Name) {
			return true
		}
	}
	return false
}

// VerifySudoPassword validates administrative elevation using PAM (when root) or sudo -S.
func VerifySudoPassword(pamService, username, password string) error {
	if !CanElevate(username) {
		return errors.New("user is not in sudo/wheel/admin group")
	}

	if os.Geteuid() == 0 {
		_, err := AuthenticatePAM(pamService, username, password)
		return err
	}

	// Unprivileged mode fallback: verify via sudo -S -v
	cmd := exec.Command("sudo", "-S", "-k", "-v")
	cmd.Stdin = bytes.NewBufferString(password + "\n")
	if out, err := cmd.CombinedOutput(); err != nil {
		return errors.New("sudo verification failed: " + string(out))
	}
	return nil
}
