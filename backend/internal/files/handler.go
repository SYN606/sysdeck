package files

import (
	"archive/zip"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/httputil"
)

const (
	maxUploadBytes      int64 = 32 << 30  // 32 GB max upload request body
	maxReadBytes        int64 = 16 << 20  // 16 MB max text editor file size
	maxWriteBodyBytes   int64 = 20 << 20  // 20 MB max JSON write request body
	maxExtractTotal     int64 = 1 << 30   // 1 GB max total uncompressed size
	maxExtractEntrySize int64 = 256 << 20 // 256 MB max per extracted file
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

func isWithinHome(u auth.UserIdentity, targetPath string) bool {
	if u.HomeDir == "" {
		return false
	}
	home := filepath.Clean(u.HomeDir)
	clean := filepath.Clean(targetPath)
	return clean == home || strings.HasPrefix(clean, home+string(filepath.Separator))
}

// resolvePath resolves symlinks through the deepest existing ancestor so non-existent targets cannot escape via symlinked parents.
func resolvePath(targetPath string) string {
	clean := filepath.Clean(targetPath)
	if resolved, err := filepath.EvalSymlinks(clean); err == nil {
		return resolved
	}
	var tail []string
	cur := clean
	for {
		parent := filepath.Dir(cur)
		if parent == cur {
			break
		}
		tail = append(tail, filepath.Base(cur))
		cur = parent
		if resolved, err := filepath.EvalSymlinks(cur); err == nil {
			for i := len(tail) - 1; i >= 0; i-- {
				resolved = filepath.Join(resolved, tail[i])
			}
			return resolved
		}
	}
	return clean
}

func ensureModifyAllowed(u auth.UserIdentity, targetPath string) error {
	if os.Geteuid() != 0 || u.IsAdmin {
		return nil
	}
	if isWithinHome(u, resolvePath(targetPath)) {
		return nil
	}
	return errors.New("administrative (sudo) access required to modify files outside your home directory")
}

// EnsureReadAllowed verifies whether user u may read targetPath when running as root.
func EnsureReadAllowed(u auth.UserIdentity, targetPath string) error {
	return ensureReadAllowed(u, targetPath)
}

// ensureReadAllowed blocks non-admin users from reading paths they lack POSIX permission for when running as root.
func ensureReadAllowed(u auth.UserIdentity, targetPath string) error {
	if os.Geteuid() != 0 || u.IsAdmin {
		return nil
	}
	clean := resolvePath(targetPath)
	// Block known sensitive system locations outright for non-admin sessions.
	if (u.UID != 0 && (clean == "/root" || strings.HasPrefix(clean, "/root"+string(filepath.Separator)))) ||
		clean == "/etc/shadow" ||
		clean == "/etc/gshadow" ||
		clean == "/etc/sudoers" ||
		strings.HasPrefix(clean, "/etc/sudoers.d"+string(filepath.Separator)) {
		return errors.New("administrative (sudo) access required to access this path")
	}
	return canUserAccessPath(u.Username, u.UID, u.GID, clean)
}

// isSafeExtractTarget prevents zip-slip path traversal outside destDir.
func isSafeExtractTarget(destDir, entryName string) (string, bool) {
	cleanDest := filepath.Clean(destDir)
	target := filepath.Clean(filepath.Join(cleanDest, entryName))
	if target == cleanDest || strings.HasPrefix(target, cleanDest+string(filepath.Separator)) {
		return target, true
	}
	return "", false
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
	if err := ensureReadAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"path":    cleanPath,
		"parent":  parent,
		"entries": items,
		"disk":    readDiskStats(cleanPath),
	})
}

// HandleRead returns the UTF-8 contents of a small text file for viewing/editing.
func HandleRead(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)
	if err := ensureReadAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	info, err := os.Stat(cleanPath)
	if err != nil || info.IsDir() {
		http.Error(w, "not a readable file", http.StatusBadRequest)
		return
	}
	if info.Size() > maxReadBytes {
		http.Error(w, "file exceeds 16MB editor limit", http.StatusRequestEntityTooLarge)
		return
	}

	data, err := os.ReadFile(cleanPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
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
	r.Body = http.MaxBytesReader(w, r.Body, maxWriteBodyBytes)
	var req writeRequest
	if err := httputil.DecodeJSON(r, &req); err != nil {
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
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
	if err := httputil.DecodeJSON(r, &req); err != nil {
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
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
	if err := httputil.DecodeJSON(r, &req); err != nil {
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "updated"})
}

type renameRequest struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// HandleRename renames or moves a file or directory.
func HandleRename(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req renameRequest
	if err := httputil.DecodeJSON(r, &req); err != nil {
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "renamed", "path": toPath})
}

type batchTransferRequest struct {
	Sources []string `json:"sources"`
	DestDir string   `json:"dest_dir"`
}

func isSubpathOrSame(parent, child string) bool {
	if child == parent {
		return true
	}
	return strings.HasPrefix(child, strings.TrimRight(parent, string(filepath.Separator))+string(filepath.Separator))
}

func uniqueCopyDest(destDir, baseName string) string {
	candidate := filepath.Join(destDir, baseName)
	if _, err := os.Lstat(candidate); os.IsNotExist(err) {
		return candidate
	}
	ext := filepath.Ext(baseName)
	stem := strings.TrimSuffix(baseName, ext)
	for i := 1; i <= 999; i++ {
		suffix := " (copy)"
		if i > 1 {
			suffix = " (copy " + strconv.Itoa(i) + ")"
		}
		next := filepath.Join(destDir, stem+suffix+ext)
		if _, err := os.Lstat(next); os.IsNotExist(err) {
			return next
		}
	}
	return candidate
}

func copyRecursive(src, dst string) error {
	info, err := os.Lstat(src)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		target, err := os.Readlink(src)
		if err != nil {
			return err
		}
		return os.Symlink(target, dst)
	}
	if info.IsDir() {
		if err := os.MkdirAll(dst, info.Mode().Perm()); err != nil {
			return err
		}
		entries, err := os.ReadDir(src)
		if err != nil {
			return err
		}
		for _, e := range entries {
			if err := copyRecursive(filepath.Join(src, e.Name()), filepath.Join(dst, e.Name())); err != nil {
				return err
			}
		}
		return nil
	}

	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, info.Mode().Perm())
	if err != nil {
		return err
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Close()
}

// HandleCopy copies one or more files/directories into dest_dir.
func HandleCopy(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req batchTransferRequest
	if err := httputil.DecodeJSON(r, &req); err != nil || len(req.Sources) == 0 || strings.TrimSpace(req.DestDir) == "" {
		http.Error(w, "sources and dest_dir are required", http.StatusBadRequest)
		return
	}
	destDir := filepath.Clean(req.DestDir)
	if err := ensureModifyAllowed(user, destDir); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	copied := make([]string, 0, len(req.Sources))
	for _, rawSrc := range req.Sources {
		src := filepath.Clean(rawSrc)
		if err := ensureReadAllowed(user, src); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		if isSubpathOrSame(src, destDir) {
			http.Error(w, "cannot copy a directory into itself", http.StatusBadRequest)
			return
		}
		dst := uniqueCopyDest(destDir, filepath.Base(src))
		if err := ensureModifyAllowed(user, dst); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		if err := copyRecursive(src, dst); err != nil {
			http.Error(w, "copy failed: "+err.Error(), http.StatusInternalServerError)
			return
		}
		copied = append(copied, dst)
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "copied", "files": copied})
}

// HandleMove moves one or more files/directories into dest_dir (supporting cross-filesystem moves).
func HandleMove(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req batchTransferRequest
	if err := httputil.DecodeJSON(r, &req); err != nil || len(req.Sources) == 0 || strings.TrimSpace(req.DestDir) == "" {
		http.Error(w, "sources and dest_dir are required", http.StatusBadRequest)
		return
	}
	destDir := filepath.Clean(req.DestDir)
	if err := ensureModifyAllowed(user, destDir); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	moved := make([]string, 0, len(req.Sources))
	for _, rawSrc := range req.Sources {
		src := filepath.Clean(rawSrc)
		if err := ensureModifyAllowed(user, src); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		if isSubpathOrSame(src, destDir) {
			http.Error(w, "cannot move a directory into itself", http.StatusBadRequest)
			return
		}
		dst := filepath.Join(destDir, filepath.Base(src))
		if dst == src {
			continue
		}
		if _, err := os.Lstat(dst); err == nil {
			http.Error(w, "destination already exists: "+filepath.Base(src), http.StatusConflict)
			return
		}
		if err := ensureModifyAllowed(user, dst); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
		if err := os.Rename(src, dst); err != nil {
			// Cross-filesystem move fallback (e.g. /home -> /mnt/data)
			var linkErr *os.LinkError
			if errors.As(err, &linkErr) && errors.Is(linkErr.Err, syscall.EXDEV) {
				if cErr := copyRecursive(src, dst); cErr != nil {
					_ = os.RemoveAll(dst)
					http.Error(w, "move failed: "+cErr.Error(), http.StatusInternalServerError)
					return
				}
				if rErr := os.RemoveAll(src); rErr != nil {
					http.Error(w, "copied but failed to remove source: "+rErr.Error(), http.StatusInternalServerError)
					return
				}
			} else {
				http.Error(w, "move failed: "+err.Error(), http.StatusInternalServerError)
				return
			}
		}
		moved = append(moved, dst)
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "moved", "files": moved})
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "deleted"})
}

// HandleUpload streams one or more multipart-uploaded files directly into the target folder.
func HandleUpload(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	r.Body = http.MaxBytesReader(w, r.Body, maxUploadBytes)

	mr, err := r.MultipartReader()
	if err != nil {
		http.Error(w, "invalid multipart upload: "+err.Error(), http.StatusBadRequest)
		return
	}

	targetDir := strings.TrimSpace(r.URL.Query().Get("path"))
	saved := make([]string, 0, 4)

	for {
		part, err := mr.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			http.Error(w, "upload failed (max 32GB): "+err.Error(), http.StatusRequestEntityTooLarge)
			return
		}

		if part.FormName() == "path" && part.FileName() == "" {
			b, _ := io.ReadAll(io.LimitReader(part, 4096))
			part.Close()
			if v := strings.TrimSpace(string(b)); v != "" {
				targetDir = v
			}
			continue
		}

		if part.FormName() != "files" || part.FileName() == "" {
			part.Close()
			continue
		}

		if targetDir == "" {
			targetDir = user.HomeDir
		}
		cleanDir := filepath.Clean(targetDir)
		if err := ensureModifyAllowed(user, cleanDir); err != nil {
			part.Close()
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}

		baseName := filepath.Base(part.FileName())
		if baseName == "." || baseName == ".." || baseName == "" {
			part.Close()
			continue
		}
		destPath := filepath.Join(cleanDir, baseName)
		if err := ensureModifyAllowed(user, destPath); err != nil {
			part.Close()
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}

		dst, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
		if err != nil {
			part.Close()
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		_, copyErr := io.Copy(dst, part)
		part.Close()
		dst.Close()
		if copyErr != nil {
			_ = os.Remove(destPath)
			http.Error(w, "upload interrupted: "+copyErr.Error(), http.StatusBadRequest)
			return
		}
		saved = append(saved, destPath)
	}

	if len(saved) == 0 {
		http.Error(w, "no files provided", http.StatusBadRequest)
		return
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{
		"status": "uploaded",
		"files":  saved,
	})
}

// HandleStream serves a media or previewable file inline with HTTP Range support.
func HandleStream(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)
	if err := ensureReadAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

	f, err := os.Open(cleanPath)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.Error(w, "not a streamable file", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Disposition", `inline; filename="`+strings.ReplaceAll(info.Name(), `"`, "")+`"`)
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

// HandleDownload streams a file, or zips a directory on the fly, as an attachment.
func HandleDownload(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	reqPath := r.URL.Query().Get("path")
	if strings.TrimSpace(reqPath) == "" {
		http.Error(w, "path is required", http.StatusBadRequest)
		return
	}
	cleanPath := filepath.Clean(reqPath)
	if err := ensureReadAllowed(user, cleanPath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}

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

func addFileToZip(zw *zip.Writer, filePath string, info os.FileInfo, zipName string) error {
	header, err := zip.FileInfoHeader(info)
	if err != nil {
		return err
	}
	header.Name = filepath.ToSlash(zipName)
	header.Method = zip.Deflate
	w, err := zw.CreateHeader(header)
	if err != nil {
		return err
	}
	f, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(w, f)
	return err
}

func addPathToZip(zw *zip.Writer, targetPath, baseInZip string) error {
	info, err := os.Stat(targetPath)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return addFileToZip(zw, targetPath, info, baseInZip)
	}

	return filepath.Walk(targetPath, func(p string, fi os.FileInfo, walkErr error) error {
		if walkErr != nil || fi.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(targetPath, p)
		if err != nil {
			return nil
		}
		_ = addFileToZip(zw, p, fi, filepath.Join(baseInZip, rel))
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
	if err := httputil.DecodeJSON(r, &req); err != nil {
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
		if err := ensureReadAllowed(user, cleanP); err != nil {
			_ = zw.Close()
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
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

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "compressed", "path": outPath})
}

type extractRequest struct {
	Path string `json:"path"`
	Dest string `json:"dest"`
}

// HandleExtract unzips a .zip archive into the destination directory (with zip-slip & zip-bomb protection).
func HandleExtract(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req extractRequest
	if err := httputil.DecodeJSON(r, &req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	archivePath := filepath.Clean(req.Path)
	destDir := filepath.Clean(req.Dest)
	if err := ensureReadAllowed(user, archivePath); err != nil {
		http.Error(w, err.Error(), http.StatusForbidden)
		return
	}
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

	var totalExtracted int64
	for _, f := range zr.File {
		target, safe := isSafeExtractTarget(destDir, f.Name)
		if !safe {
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
		remaining := maxExtractTotal - totalExtracted
		limit := min(maxExtractEntrySize, remaining)
		written, copyErr := io.Copy(out, io.LimitReader(rc, limit+1))
		rc.Close()
		out.Close()
		if copyErr != nil {
			http.Error(w, copyErr.Error(), http.StatusInternalServerError)
			return
		}
		if written > limit {
			_ = os.Remove(target)
			http.Error(w, "archive exceeds safe extraction size limit", http.StatusRequestEntityTooLarge)
			return
		}
		totalExtracted += written
	}

	httputil.WriteJSON(w, http.StatusOK, map[string]any{"status": "extracted", "dest": destDir})
}

// HandleZipDownload streams multiple selected files/folders as a single .zip download.
func HandleZipDownload(w http.ResponseWriter, r *http.Request) {
	user, _ := auth.UserFromContext(r.Context())
	var req struct {
		Paths []string `json:"paths"`
	}
	if err := httputil.DecodeJSON(r, &req); err != nil || len(req.Paths) == 0 {
		http.Error(w, "paths are required", http.StatusBadRequest)
		return
	}
	for _, p := range req.Paths {
		if err := ensureReadAllowed(user, filepath.Clean(p)); err != nil {
			http.Error(w, err.Error(), http.StatusForbidden)
			return
		}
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
