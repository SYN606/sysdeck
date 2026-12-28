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

type DiskStats struct {
	TotalBytes uint64 `json:"total_bytes"`
	UsedBytes  uint64 `json:"used_bytes"`
	FreeBytes  uint64 `json:"free_bytes"`
}

func readDiskStats(dirPath string) DiskStats {
	return DiskStats{}
}

func canUserAccessPath(username string, uid, gid uint32, targetPath string) error {
	return nil
}
