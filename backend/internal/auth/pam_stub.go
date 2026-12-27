//go:build !linux

package auth

import "errors"

// AuthenticatePAM is only supported on Linux hosts.
func AuthenticatePAM(service, username, password string) (*UserIdentity, error) {
	return nil, errors.New("PAM authentication is only supported on Linux")
}
