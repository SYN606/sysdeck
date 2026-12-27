//go:build linux

package files

import (
	"fmt"
	"os"
	"os/user"
	"strconv"
	"syscall"
)

func resolveOwnerGroup(info os.FileInfo) (string, string) {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return "-", "-"
	}

	uidStr := strconv.FormatUint(uint64(st.Uid), 10)
	gidStr := strconv.FormatUint(uint64(st.Gid), 10)

	owner := uidStr
	if u, err := user.LookupId(uidStr); err == nil {
		owner = u.Username
	}
	group := gidStr
	if g, err := user.LookupGroupId(gidStr); err == nil {
		group = g.Name
	}
	return owner, group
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
	var st syscall.Statfs_t
	if err := syscall.Statfs(dirPath, &st); err != nil {
		return DiskStats{}
	}
	total := st.Blocks * uint64(st.Bsize)
	free := st.Bavail * uint64(st.Bsize)
	used := uint64(0)
	if total > free {
		used = total - free
	}
	return DiskStats{
		TotalBytes: total,
		UsedBytes:  used,
		FreeBytes:  free,
	}
}
