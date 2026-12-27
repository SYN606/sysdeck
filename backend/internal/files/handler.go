package files

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/user/sysdeck/internal/auth"
)

// Entry describes a file or directory item with POSIX metadata.
type Entry struct {
	Name      string `json:"name"`
	Path      string `json:"path"`
	IsDir     bool   `json:"is_dir"`
	Size      int64  `json:"size"`
	Mode      string `json:"mode"`
	OctalMode string `json:"octal_mode"`
	Owner     string `json:"owner"`
	Group     string `json:"group"`
	ModTime   int64  `json:"mod_time"`
}

func ensureModifyAllowed(u auth.UserIdentity, targetPath string) error {
	if os.Geteuid() != 0 || u.IsAdmin {
		return nil
	}
	home := filepath.Clean(u.HomeDir)
	clean := filepath.Clean(targetPath)
	if clean == home || strings.HasPrefix(clean, home+string(filepath.Separator)) {
		return nil
	}
	return errors.New("administrative (sudo) access required to modify files outside your home directory")
}

// HandleList lists directory contents, defaulting to the user's home directory.
func HandleList(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	reqPath := r.URL.Query().Get("path")
	if reqPath == "" {
		reqPath = user.HomeDir
	}
	cleanPath := filepath.Clean(reqPath)

	entries, err := os.ReadDir(cleanPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	items := make([]Entry, 0, len(entries))
	for _, e := range entries {
		info, err := e.Info()
		if err != nil {
			continue
		}
		owner, group := resolveOwnerGroup(info)
		items = append(items, Entry{
			Name:      e.Name(),
			Path:      filepath.Join(cleanPath, e.Name()),
			IsDir:     e.IsDir(),
			Size:      info.Size(),
			Mode:      info.Mode().String(),
			OctalMode: formatOctalMode(info),
			Owner:     owner,
			Group:     group,
			ModTime:   info.ModTime().Unix(),
		})
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].IsDir != items[j].IsDir {
			return items[i].IsDir
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})

	parent := filepath.Dir(cleanPath)
	if parent == cleanPath {
		parent = ""
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"path":    cleanPath,
		"parent":  parent,
		"entries": items,
		"disk":    readDiskStats(cleanPath),
	})
}

// HandleRead returns the UTF-8 contents of a small text file for viewing/editing.
func HandleRead(w http.ResponseWriter, r *http.Request) {
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)

	info, err := os.Stat(cleanPath)
	if err != nil || info.IsDir() {
		http.Error(w, "not a readable file", http.StatusBadRequest)
		return
	}
	if info.Size() > 2*1024*1024 {
		http.Error(w, "file exceeds 2MB editor limit", http.StatusRequestEntityTooLarge)
		return
	}

	data, err := os.ReadFile(cleanPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"path":    cleanPath,
		"content": string(data),
	})
}

type writeRequest struct {
	Path    string `json:"path"`
	Content string `json:"content"`
}

// HandleWrite saves updated text content to an existing or new file.
func HandleWrite(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req writeRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Path) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(req.Path)
	if err := ensureModifyAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	perm := os.FileMode(0644)
	if info, err := os.Stat(cleanPath); err == nil {
		if info.IsDir() {
			http.Error(w, "cannot overwrite directory", http.StatusBadRequest)
			return
		}
		perm = info.Mode().Perm()
	}

	if err := os.WriteFile(cleanPath, []byte(req.Content), perm); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"status": "saved",
		"path":   cleanPath,
	})
}

type mkdirRequest struct {
	Path string `json:"path"`
}

// HandleMkdir creates a new directory.
func HandleMkdir(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req mkdirRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if strings.TrimSpace(req.Path) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(req.Path)
	if err := ensureModifyAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	if err := os.MkdirAll(cleanPath, 0755); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"status": "created",
		"path":   cleanPath,
	})
}

type chmodRequest struct {
	Path string `json:"path"`
	Mode string `json:"mode"`
}

// HandleChmod updates POSIX permissions (e.g. "0755") on a file or directory.
func HandleChmod(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req chmodRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(req.Path)
	if err := ensureModifyAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	parsed, err := strconv.ParseUint(strings.TrimSpace(req.Mode), 8, 32)
	if err != nil {
		http.Error(w, "invalid octal mode (example: 0755)", http.StatusBadRequest)
		return
	}

	if err := os.Chmod(cleanPath, os.FileMode(parsed)); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "updated"})
}

type renameRequest struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// HandleRename renames or moves a file or directory.
func HandleRename(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req renameRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	fromPath := filepath.Clean(req.From)
	toPath := filepath.Clean(req.To)
	if err := ensureModifyAllowed(user, fromPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}
	if err := ensureModifyAllowed(user, toPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	if err := os.Rename(fromPath, toPath); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "renamed", "path": toPath})
}

// HandleDelete deletes a file or directory recursively.
func HandleDelete(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)
	if cleanPath == "/" {
		http.Error(w, "cannot delete root directory", http.StatusForbidden)
		return
	}
	if err := ensureModifyAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	if err := os.RemoveAll(cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "deleted"})
}

// HandleUpload saves one or more multipart-uploaded files into the target folder.
func HandleUpload(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		http.Error(w, "invalid multipart upload: "+err.Error(), http.StatusBadRequest)
		return
	}

	targetDir := r.FormValue("path")
	if strings.TrimSpace(targetDir) == "" {
		targetDir = user.HomeDir
	}
	cleanDir := filepath.Clean(targetDir)
	if err := ensureModifyAllowed(user, cleanDir); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	files := r.MultipartForm.File["files"]
	if len(files) == 0 {
		http.Error(w, "no files provided", http.StatusBadRequest)
		return
	}

	saved := make([]string, 0, len(files))
	for _, fh := range files {
		baseName := filepath.Base(fh.Filename)
		if baseName == "." || baseName == ".." || baseName == "" {
			continue
		}
		destPath := filepath.Join(cleanDir, baseName)
		if err := ensureModifyAllowed(user, destPath); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}

		src, err := fh.Open()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		dst, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			src.Close()
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_, copyErr := io.Copy(dst, src)
		src.Close()
		dst.Close()
		if copyErr != nil {
			http.Error(w, copyErr.Error(), http.StatusInternalServerError)
			return
		}
		saved = append(saved, destPath)
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"status": "uploaded",
		"files":  saved,
	})
}

// HandleDownload streams a file, or zips a directory on the fly, as an attachment.
func HandleDownload(w http.ResponseWriter, r *http.Request) {
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)

	info, err := os.Stat(cleanPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}

	baseName := filepath.Base(cleanPath)
	if !info.IsDir() {
		w.Header().Set("Content-Disposition", `attachment; filename="`+strings.ReplaceAll(baseName, `"`, "")+`"`)
		http.ServeFile(w, r, cleanPath)
		return
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+strings.ReplaceAll(baseName, `"`, "")+`.zip"`)

	zw := zip.NewWriter(w)
	defer zw.Close()

	_ = filepath.Walk(cleanPath, func(p string, fi os.FileInfo, walkErr error) error {
		if walkErr != nil || fi.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(cleanPath, p)
		if err != nil {
			return nil
		}
		header, err := zip.FileInfoHeader(fi)
		if err != nil {
			return nil
		}
		header.Name = filepath.ToSlash(rel)
		header.Method = zip.Deflate

		writer, err := zw.CreateHeader(header)
		if err != nil {
			return nil
		}
		f, err := os.Open(p)
		if err != nil {
			return nil
		}
		defer f.Close()
		_, _ = io.Copy(writer, f)
		return nil
	})
}

func addPathToZip(zw *zip.Writer, targetPath, baseInZip string) error {
	info, err := os.Stat(targetPath)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		header, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		header.Name = filepath.ToSlash(baseInZip)
		header.Method = zip.Deflate
		w, err := zw.CreateHeader(header)
		if err != nil {
			return err
		}
		f, err := os.Open(targetPath)
		if err != nil {
			return err
		}
		defer f.Close()
		_, err = io.Copy(w, f)
		return err
	}

	return filepath.Walk(targetPath, func(p string, fi os.FileInfo, walkErr error) error {
		if walkErr != nil || fi.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(targetPath, p)
		if err != nil {
			return nil
		}
		header, err := zip.FileInfoHeader(fi)
		if err != nil {
			return nil
		}
		header.Name = filepath.ToSlash(filepath.Join(baseInZip, rel))
		header.Method = zip.Deflate
		w, err := zw.CreateHeader(header)
		if err != nil {
			return nil
		}
		f, err := os.Open(p)
		if err != nil {
			return nil
		}
		defer f.Close()
		_, _ = io.Copy(w, f)
		return nil
	})
}

type compressRequest struct {
	Paths  []string `json:"paths"`
	Output string   `json:"output"`
}

// HandleCompress creates a .zip archive on disk from one or more selected paths.
func HandleCompress(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req compressRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if len(req.Paths) == 0 || strings.TrimSpace(req.Output) == "" {
		http.Error(w, "paths and output are required", http.StatusBadRequest)
		return
	}

	outPath := filepath.Clean(req.Output)
	if !strings.HasSuffix(strings.ToLower(outPath), ".zip") {
		outPath += ".zip"
	}
	if err := ensureModifyAllowed(user, outPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	f, err := os.Create(outPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	defer f.Close()

	zw := zip.NewWriter(f)
	for _, p := range req.Paths {
		cleanP := filepath.Clean(p)
		if err := addPathToZip(zw, cleanP, filepath.Base(cleanP)); err != nil {
			_ = zw.Close()
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	if err := zw.Close(); err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "compressed", "path": outPath})
}

type extractRequest struct {
	Path string `json:"path"`
	Dest string `json:"dest"`
}

// HandleExtract unzips a .zip archive into the destination directory (with zip-slip protection).
func HandleExtract(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req extractRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	archivePath := filepath.Clean(req.Path)
	destDir := filepath.Clean(req.Dest)
	if err := ensureModifyAllowed(user, destDir); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	zr, err := zip.OpenReader(archivePath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	defer zr.Close()

	for _, f := range zr.File {
		target := filepath.Join(destDir, f.Name)
		// Prevent zip-slip path traversal
		if !strings.HasPrefix(filepath.Clean(target), destDir+string(filepath.Separator)) && filepath.Clean(target) != destDir {
			http.Error(w, "unsafe path in archive: "+f.Name, http.StatusBadRequest)
			return
		}
		if f.FileInfo().IsDir() {
			_ = os.MkdirAll(target, 0755)
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0755); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		rc, err := f.Open()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, f.Mode())
		if err != nil {
			rc.Close()
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_, copyErr := io.Copy(out, rc)
		rc.Close()
		out.Close()
		if copyErr != nil {
			http.Error(w, copyErr.Error(), http.StatusInternalServerError)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "extracted", "dest": destDir})
}

// HandleZipDownload streams multiple selected files/folders as a single .zip download.
func HandleZipDownload(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Paths []string `json:"paths"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.Paths) == 0 {
		http.Error(w, "paths are required", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="sysdeck-selection.zip"`)

	zw := zip.NewWriter(w)
	defer zw.Close()

	for _, p := range req.Paths {
		cleanP := filepath.Clean(p)
		_ = addPathToZip(zw, cleanP, filepath.Base(cleanP))
	}
}
