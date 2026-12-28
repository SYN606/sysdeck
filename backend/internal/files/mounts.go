package files

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/httputil"
)

// StorageDevice describes a physical disk, partition, LVM volume, or mounted filesystem.
type StorageDevice struct {
	Name       string `json:"name"`
	Device     string `json:"device"`
	Type       string `json:"type"`
	FSType     string `json:"fstype"`
	Label      string `json:"label"`
	Model      string `json:"model"`
	MountPoint string `json:"mount_point"`
	Mounted    bool   `json:"mounted"`
	Accessible bool   `json:"accessible"`
	Virtual    bool   `json:"virtual"`
	TotalBytes uint64 `json:"total_bytes"`
	UsedBytes  uint64 `json:"used_bytes"`
	FreeBytes  uint64 `json:"free_bytes"`
}

type lsblkOutput struct {
	BlockDevices []lsblkNode `json:"blockdevices"`
}

type lsblkNode struct {
	Name       string      `json:"name"`
	Size       any         `json:"size"`
	Type       string      `json:"type"`
	MountPoint *string     `json:"mountpoint"`
	MountPts   []*string   `json:"mountpoints"`
	FSType     *string     `json:"fstype"`
	Label      *string     `json:"label"`
	Model      *string     `json:"model"`
	Children   []lsblkNode `json:"children"`
}

var interestingMountFS = map[string]bool{
	"ext4":       true,
	"ext3":       true,
	"ext2":       true,
	"xfs":        true,
	"btrfs":      true,
	"vfat":       true,
	"exfat":      true,
	"ntfs":       true,
	"ntfs3":      true,
	"fuseblk":    true,
	"9p":         true,
	"drvfs":      true,
	"nfs":        true,
	"nfs4":       true,
	"cifs":       true,
	"smb3":       true,
	"zfs":        true,
	"fuse.sshfs": true,
	"tmpfs":      true,
	"squashfs":   true,
	"overlay":    true,
}

// HandleMounts returns all detected disks, partitions, and mounted filesystems.
func HandleMounts(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var devices []StorageDevice
	seenMounts := make(map[string]bool)

	if out, err := cmdexec.Output(
		r.Context(),
		5*time.Second,
		"lsblk", "-J", "-b", "-o", "NAME,SIZE,TYPE,MOUNTPOINT,FSTYPE,LABEL,MODEL",
	); err == nil {
		for _, dev := range parseLsblkJSON(out) {
			if dev.Mounted {
				if !isVisibleMountPoint(dev.MountPoint) {
					continue
				}
				stats := readDiskStats(dev.MountPoint)
				if stats.TotalBytes > 0 {
					dev.TotalBytes = stats.TotalBytes
					dev.UsedBytes = stats.UsedBytes
					dev.FreeBytes = stats.FreeBytes
				}
				dev.Accessible = ensureReadAllowed(user, dev.MountPoint) == nil
				seenMounts[dev.MountPoint] = true
			}
			devices = append(devices, dev)
		}
	}

	if data, err := os.ReadFile("/proc/mounts"); err == nil {
		for _, m := range parseProcMounts(string(data)) {
			if seenMounts[m.MountPoint] {
				continue
			}
			stats := readDiskStats(m.MountPoint)
			if stats.TotalBytes == 0 {
				continue
			}
			m.TotalBytes = stats.TotalBytes
			m.UsedBytes = stats.UsedBytes
			m.FreeBytes = stats.FreeBytes
			m.Accessible = ensureReadAllowed(user, m.MountPoint) == nil
			seenMounts[m.MountPoint] = true
			devices = append(devices, m)
		}
	}

	if devices == nil {
		devices = []StorageDevice{}
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"devices": devices,
	})
}

func parseLsblkJSON(raw []byte) []StorageDevice {
	var parsed lsblkOutput
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil
	}
	var out []StorageDevice
	flattenLsblk(parsed.BlockDevices, "", &out)
	return out
}

func flattenLsblk(nodes []lsblkNode, inheritedModel string, out *[]StorageDevice) {
	for _, n := range nodes {
		typ := strings.ToLower(strings.TrimSpace(n.Type))
		size := parseSizeAny(n.Size)
		isVirtual := typ == "loop" || typ == "zram" || typ == "ram" || typ == "nbd"

		model := strings.TrimSpace(derefStr(n.Model))
		if model == "" {
			model = inheritedModel
		}

		mp := strings.TrimSpace(derefStr(n.MountPoint))
		if mp == "" && len(n.MountPts) > 0 {
			for _, candidate := range n.MountPts {
				if s := strings.TrimSpace(derefStr(candidate)); s != "" {
					mp = s
					break
				}
			}
		}

		fstype := strings.TrimSpace(derefStr(n.FSType))
		label := strings.TrimSpace(derefStr(n.Label))

		// Skip empty unallocated loop/ram slots, but keep active virtual disks.
		if isVirtual && size == 0 && mp == "" && fstype == "" {
			continue
		}

		// Include physical disks, partitions, LVM/crypt volumes, active virtual disks, or anything mounted/formatted.
		if typ == "disk" || typ == "part" || typ == "lvm" || typ == "crypt" || typ == "rom" || isVirtual || mp != "" || fstype != "" {
			*out = append(*out, StorageDevice{
				Name:       n.Name,
				Device:     "/dev/" + n.Name,
				Type:       typ,
				FSType:     fstype,
				Label:      label,
				Model:      model,
				MountPoint: mp,
				Mounted:    mp != "" && mp != "[SWAP]",
				Virtual:    isVirtual,
				TotalBytes: size,
			})
		}

		if len(n.Children) > 0 {
			flattenLsblk(n.Children, model, out)
		}
	}
}

func parseProcMounts(content string) []StorageDevice {
	var out []StorageDevice
	seen := make(map[string]bool)

	for _, line := range strings.Split(content, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 3 {
			continue
		}
		src := decodeMountOctals(fields[0])
		mp := decodeMountOctals(fields[1])
		fs := fields[2]

		if !interestingMountFS[fs] || !isVisibleMountPoint(mp) || seen[mp] {
			continue
		}
		seen[mp] = true

		name := filepath.Base(mp)
		if mp == "/" {
			name = "Root (/)"
		}
		if strings.HasSuffix(src, `:\`) || strings.HasSuffix(src, ":/") {
			name = strings.TrimSuffix(strings.TrimSuffix(src, `\`), "/")
		}

		isVirtual := fs == "tmpfs" || fs == "squashfs" || fs == "overlay"
		if fs == "tmpfs" && mp != "/tmp" && mp != "/dev/shm" {
			continue
		}

		out = append(out, StorageDevice{
			Name:       name,
			Device:     src,
			Type:       "mount",
			FSType:     fs,
			MountPoint: mp,
			Mounted:    true,
			Virtual:    isVirtual,
		})
	}
	return out
}

func isVisibleMountPoint(mp string) bool {
	if mp == "" || mp == "[SWAP]" || mp == "none" {
		return false
	}
	for _, prefix := range []string{"/sys/", "/proc/", "/dev/pts", "/dev/mqueue", "/dev/hugepages", "/run/", "/var/lib/docker/", "/usr/lib/wsl/"} {
		if strings.HasPrefix(mp, prefix) || mp == strings.TrimSuffix(prefix, "/") {
			return false
		}
	}
	return true
}

func decodeMountOctals(s string) string {
	s = strings.ReplaceAll(s, `\040`, " ")
	s = strings.ReplaceAll(s, `\011`, "\t")
	s = strings.ReplaceAll(s, `\134`, `\`)
	return s
}

func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func parseSizeAny(v any) uint64 {
	switch val := v.(type) {
	case float64:
		if val > 0 {
			return uint64(val)
		}
	case int64:
		if val > 0 {
			return uint64(val)
		}
	case string:
		if n, err := strconv.ParseUint(strings.TrimSpace(val), 10, 64); err == nil {
			return n
		}
	}
	return 0
}
