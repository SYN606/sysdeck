//go:build !linux

package auth

import "errors"

func CanElevate(username string) bool { return false }

func VerifySudoPassword(pamService, username, password string) error {
	return errors.New("sudo elevation is only supported on Linux")
}
