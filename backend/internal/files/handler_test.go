package files

import (
	"path/filepath"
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
