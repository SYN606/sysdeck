//go:build linux

package files

import (
	"errors"
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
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

func userGroupSet(uUsername string, primaryGID uint32) map[uint32]bool {
	gids := map[uint32]bool{primaryGID: true}
	if usr, err := user.Lookup(uUsername); err == nil {
		if ids, err := usr.GroupIds(); err == nil {
			for _, idStr := range ids {
				if gid, err := strconv.ParseUint(idStr, 10, 32); err == nil {
					gids[uint32(gid)] = true
				}
			}
		}
	}
	return gids
}

func hasPosixPerm(info os.FileInfo, uid uint32, gids map[uint32]bool, need uint32) bool {
	st, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return false
	}
	perm := uint32(info.Mode().Perm())
	if st.Uid == uid {
		return ((perm >> 6) & need) == need
	}
	if gids[st.Gid] {
		return ((perm >> 3) & need) == need
	}
	return (perm & need) == need
}

// canUserAccessPath verifies POSIX traverse (x) on ancestors and read (r/rx) on targetPath.
func canUserAccessPath(username string, uid, gid uint32, targetPath string) error {
	gids := userGroupSet(username, gid)
	clean := filepath.Clean(targetPath)

	// Walk every directory from "/" down to parent of clean.
	parts := strings.Split(strings.TrimPrefix(clean, string(filepath.Separator)), string(filepath.Separator))
	cur := string(filepath.Separator)
	for i, part := range parts {
		if part == "" {
			continue
		}
		if cur == string(filepath.Separator) {
			cur = string(filepath.Separator) + part
		} else {
			cur = filepath.Join(cur, part)
		}
		info, err := os.Stat(cur)
		if err != nil {
			if os.IsPermission(err) {
				return errors.New("administrative (sudo) access required to access this path")
			}
			// Non-existent path (e.g. checking before create) — parent checks already ran.
			return nil
		}
		isLast := i == len(parts)-1
		if !isLast {
			if !hasPosixPerm(info, uid, gids, 0o1) {
				return errors.New("administrative (sudo) access required to traverse this directory")
			}
			continue
		}
		if info.IsDir() {
			if !hasPosixPerm(info, uid, gids, 0o5) {
				return errors.New("administrative (sudo) access required to open this folder")
			}
		} else if !hasPosixPerm(info, uid, gids, 0o4) {
			return errors.New("administrative (sudo) access required to read this file")
		}
	}

	// Special case: "/" itself.
	if clean == string(filepath.Separator) {
		info, err := os.Stat(clean)
		if err == nil && !hasPosixPerm(info, uid, gids, 0o5) {
			return errors.New("administrative (sudo) access required to open this folder")
		}
	}
	return nil
}
