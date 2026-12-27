//go:build !linux

package files

import (
	"fmt"
	"os"
)

func resolveOwnerGroup(info os.FileInfo) (string, string) {
	return "-", "-"
}

func formatOctalMode(info os.FileInfo) string {
	return fmt.Sprintf("%04o", info.Mode().Perm())
}
