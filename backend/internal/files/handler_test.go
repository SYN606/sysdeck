package files

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func TestIsSafeExtractTarget(t *testing.T) {
	dest := filepath.Join(t.TempDir(), "extract")

	if target, ok := isSafeExtractTarget(dest, "docs/readme.txt"); !ok || target != filepath.Join(dest, "docs", "readme.txt") {
		t.Fatalf("expected valid path, got (%q, %v)", target, ok)
	}
	if _, ok := isSafeExtractTarget(dest, "../../etc/passwd"); ok {
		t.Fatal("expected zip-slip path to be rejected")
	}
}

func TestAddPathToZipDirectory(t *testing.T) {
	srcDir := t.TempDir()
	for _, name := range []string{"a.txt", "b.txt", filepath.Join("sub", "c.txt")} {
		full := filepath.Join(srcDir, name)
		if err := os.MkdirAll(filepath.Dir(full), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("hello "+name), 0644); err != nil {
			t.Fatal(err)
		}
	}

	zipPath := filepath.Join(t.TempDir(), "out.zip")
	f, err := os.Create(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	if err := addPathToZip(zw, srcDir, "bundle"); err != nil {
		t.Fatalf("addPathToZip failed: %v", err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	f.Close()

	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	defer zr.Close()
	if len(zr.File) != 3 {
		t.Fatalf("expected 3 entries in zip, got %d", len(zr.File))
	}
}
