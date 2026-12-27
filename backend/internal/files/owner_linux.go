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
