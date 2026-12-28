//go:build linux

package auth

import (
	"context"
	"errors"
	"os"
	"os/user"
	"slices"
	"time"

	"github.com/user/sysdeck/internal/cmdexec"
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

	// Unprivileged mode fallback: verify via sudo -S -v with bounded timeout
	if out, err := cmdexec.CombinedOutputWithStdin(context.Background(), 10*time.Second, password+"\n", "sudo", "-S", "-k", "-v"); err != nil {
		return errors.New("sudo verification failed: " + string(out))
	}
	return nil
}
