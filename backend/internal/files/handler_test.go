package files

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/user/sysdeck/internal/auth"
)

func TestIsSafeExtractTarget(t *testing.T) {
	dest := filepath.Clean("/tmp/dest")

	tests := []struct {
		name      string
		entryName string
		wantOK    bool
		wantPath  string
	}{
		{name: "simple file", entryName: "notes.txt", wantOK: true, wantPath: filepath.Join(dest, "notes.txt")},
		{name: "nested file", entryName: "sub/dir/file.go", wantOK: true, wantPath: filepath.Join(dest, "sub", "dir", "file.go")},
		{name: "dot entry", entryName: ".", wantOK: true, wantPath: dest},
		{name: "parent traversal", entryName: "../evil.txt", wantOK: false},
		{name: "nested traversal", entryName: "sub/../../evil.txt", wantOK: false},
		{name: "prefix collision", entryName: "../dest2/evil.txt", wantOK: false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := isSafeExtractTarget(dest, tc.entryName)
			if ok != tc.wantOK {
				t.Fatalf("isSafeExtractTarget(%q, %q) ok=%v, want %v (got=%q)", dest, tc.entryName, ok, tc.wantOK, got)
			}
			if ok && got != tc.wantPath {
				t.Fatalf("got path %q, want %q", got, tc.wantPath)
			}
		})
	}
}

func TestIsWithinHome(t *testing.T) {
	u := auth.UserIdentity{Username: "john", HomeDir: "/home/john"}

	tests := []struct {
		name string
		path string
		want bool
	}{
		{name: "exact home", path: "/home/john", want: true},
		{name: "nested file", path: "/home/john/docs/a.txt", want: true},
		{name: "unclean path inside", path: "/home/john/docs/../a.txt", want: true},
		{name: "sibling prefix collision", path: "/home/john2/a.txt", want: false},
		{name: "parent dir", path: "/home", want: false},
		{name: "etc shadow", path: "/etc/shadow", want: false},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := isWithinHome(u, tc.path); got != tc.want {
				t.Fatalf("isWithinHome(%q)=%v, want %v", tc.path, got, tc.want)
			}
		})
	}

	if isWithinHome(auth.UserIdentity{}, "/home/john") {
		t.Fatal("empty HomeDir must never match")
	}
}

func TestParseLsblkJSON(t *testing.T) {
	sample := `{
		"blockdevices": [
			{
				"name": "nvme0n1",
				"size": 512110190592,
				"type": "disk",
				"mountpoint": null,
				"fstype": null,
				"label": null,
				"model": "Samsung SSD 980",
				"children": [
					{
						"name": "nvme0n1p1",
						"size": "536870912",
						"type": "part",
						"mountpoint": "/boot/efi",
						"fstype": "vfat",
						"label": "EFI",
						"model": null
					},
					{
						"name": "nvme0n1p2",
						"size": 511572271104,
						"type": "part",
						"mountpoint": "/",
						"fstype": "ext4",
						"label": "fedora",
						"model": null
					}
				]
			},
			{
				"name": "loop0",
				"size": 67108864,
				"type": "loop",
				"mountpoint": "/snap/core22/1",
				"fstype": "squashfs"
			}
		]
	}`

	devs := parseLsblkJSON([]byte(sample))
	if len(devs) != 4 {
		t.Fatalf("expected 4 devices (including virtual loop0), got %d: %+v", len(devs), devs)
	}
	if devs[0].Name != "nvme0n1" || devs[0].Mounted || devs[0].Model != "Samsung SSD 980" || devs[0].Virtual {
		t.Fatalf("unexpected disk entry: %+v", devs[0])
	}
	if devs[3].Name != "loop0" || !devs[3].Virtual {
		t.Fatalf("expected loop0 to be marked virtual: %+v", devs[3])
	}
	if devs[1].Name != "nvme0n1p1" || devs[1].TotalBytes != 536870912 || !devs[1].Mounted || devs[1].MountPoint != "/boot/efi" {
		t.Fatalf("unexpected first partition: %+v", devs[1])
	}
	if devs[2].Name != "nvme0n1p2" || devs[2].FSType != "ext4" || devs[2].Label != "fedora" {
		t.Fatalf("unexpected second partition: %+v", devs[2])
	}
}

func TestParseProcMounts(t *testing.T) {
	sample := `
/dev/sdd / ext4 rw,relatime 0 0
C:\134 /mnt/c 9p rw,dirsync 0 0
D:\134 /mnt/d 9p rw,dirsync 0 0
proc /proc proc rw 0 0
/dev/loop0 /snap/core/1 squashfs ro 0 0
`
	mounts := parseProcMounts(sample)
	if len(mounts) != 4 {
		t.Fatalf("expected 4 visible mounts (including virtual squashfs), got %d: %+v", len(mounts), mounts)
	}
	if mounts[0].MountPoint != "/" || mounts[0].Name != "Root (/)" || mounts[0].Virtual {
		t.Fatalf("unexpected root mount: %+v", mounts[0])
	}
	if mounts[3].MountPoint != "/snap/core/1" || !mounts[3].Virtual {
		t.Fatalf("expected snap squashfs mount to be marked virtual: %+v", mounts[3])
	}
	if mounts[1].MountPoint != "/mnt/c" || mounts[1].Name != "C:" {
		t.Fatalf("unexpected C: mount: %+v", mounts[1])
	}
	if mounts[2].MountPoint != "/mnt/d" || mounts[2].Name != "D:" {
		t.Fatalf("unexpected D: mount: %+v", mounts[2])
	}
}

func TestBuildFFmpegHLSArgs(t *testing.T) {
	swArgs := strings.Join(buildFFmpegHLSArgs("/tmp/movie.mkv", "/tmp/out", "720p", "software"), " ")
	if !strings.Contains(swArgs, "-threads 2") || !strings.Contains(swArgs, "libx264") {
		t.Fatalf("expected CPU-capped libx264 args, got: %s", swArgs)
	}

	vaapiArgs := strings.Join(buildFFmpegHLSArgs("/tmp/movie.mkv", "/tmp/out", "480p", "vaapi"), " ")
	if !strings.Contains(vaapiArgs, "h264_vaapi") || !strings.Contains(vaapiArgs, "480") {
		t.Fatalf("expected VAAPI GPU args, got: %s", vaapiArgs)
	}

	audioArgs := strings.Join(buildFFmpegHLSArgs("/tmp/song.flac", "/tmp/out", "audio", "software"), " ")
	if !strings.Contains(audioArgs, "-vn") || !strings.Contains(audioArgs, "aac") {
		t.Fatalf("expected audio-only AAC args, got: %s", audioArgs)
	}
}
