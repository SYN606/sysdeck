package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/user/sysdeck/internal/auth"
	"github.com/user/sysdeck/internal/cmdexec"
	"github.com/user/sysdeck/internal/config"
	"github.com/user/sysdeck/internal/httputil"
)

const (
	githubLatestURL = "https://api.github.com/repos/SYN606/sysdeck/releases/latest"
	cacheTTL        = 30 * time.Minute
)

type githubAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
	Size               int64  `json:"size"`
}

type githubRelease struct {
	TagName     string        `json:"tag_name"`
	Name        string        `json:"name"`
	Body        string        `json:"body"`
	HTMLURL     string        `json:"html_url"`
	PublishedAt string        `json:"published_at"`
	Assets      []githubAsset `json:"assets"`
}

type CheckResult struct {
	CurrentVersion  string `json:"current_version"`
	LatestVersion   string `json:"latest_version"`
	UpdateAvailable bool   `json:"update_available"`
	ReleaseURL      string `json:"release_url"`
	ReleaseNotes    string `json:"release_notes"`
	PublishedAt     string `json:"published_at"`
	AssetName       string `json:"asset_name,omitempty"`
	CanSelfUpdate   bool   `json:"can_self_update"`
	Error           string `json:"error,omitempty"`
}

var (
	cacheMu     sync.Mutex
	cachedRel   *githubRelease
	cachedAt    time.Time
	updateBusy  sync.Mutex
	httpClient  = &http.Client{Timeout: 15 * time.Second}
	dlClient    = &http.Client{Timeout: 3 * time.Minute}
)

func normalizeVer(v string) string {
	v = strings.TrimSpace(v)
	v = strings.TrimPrefix(v, "v")
	v = strings.TrimPrefix(v, "V")
	if idx := strings.IndexByte(v, '-'); idx >= 0 {
		v = v[:idx]
	}
	return v
}

func isNewerVersion(latest, current string) bool {
	lParts := strings.Split(normalizeVer(latest), ".")
	cParts := strings.Split(normalizeVer(current), ".")
	maxLen := len(lParts)
	if len(cParts) > maxLen {
		maxLen = len(cParts)
	}
	for i := 0; i < maxLen; i++ {
		var lNum, cNum int
		if i < len(lParts) {
			lNum, _ = strconv.Atoi(lParts[i])
		}
		if i < len(cParts) {
			cNum, _ = strconv.Atoi(cParts[i])
		}
		if lNum > cNum {
			return true
		}
		if lNum < cNum {
			return false
		}
	}
	return false
}

func expectedAssetNames() (binName, shaName string) {
	arch := runtime.GOARCH
	binName = "sysdeck-linux-" + arch
	shaName = binName + ".sha256"
	return binName, shaName
}

func fetchLatestRelease(force bool) (*githubRelease, error) {
	cacheMu.Lock()
	if !force && cachedRel != nil && time.Since(cachedAt) < cacheTTL {
		rel := cachedRel
		cacheMu.Unlock()
		return rel, nil
	}
	cacheMu.Unlock()

	req, err := http.NewRequest(http.MethodGet, githubLatestURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "SysDeck/"+config.Version)

	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github api returned %d", resp.StatusCode)
	}

	var rel githubRelease
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&rel); err != nil {
		return nil, err
	}

	cacheMu.Lock()
	cachedRel = &rel
	cachedAt = time.Now()
	cacheMu.Unlock()
	return &rel, nil
}

func findAssets(rel *githubRelease) (binAsset, shaAsset *githubAsset) {
	binName, shaName := expectedAssetNames()
	for i := range rel.Assets {
		a := &rel.Assets[i]
		if a.Name == binName {
			binAsset = a
		} else if a.Name == shaName {
			shaAsset = a
		}
	}
	return binAsset, shaAsset
}

func isAllowedDownloadURL(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	return host == "github.com" ||
		host == "objects.githubusercontent.com" ||
		host == "release-assets.githubusercontent.com"
}

// HandleCheck checks GitHub Releases for a newer SysDeck version.
func HandleCheck(w http.ResponseWriter, r *http.Request) {
	force := r.URL.Query().Get("force") == "1"
	rel, err := fetchLatestRelease(force)
	if err != nil {
		httputil.WriteJSON(w, http.StatusOK, CheckResult{
			CurrentVersion: config.Version,
			Error:          err.Error(),
		})
		return
	}

	binAsset, shaAsset := findAssets(rel)
	res := CheckResult{
		CurrentVersion:  config.Version,
		LatestVersion:   normalizeVer(rel.TagName),
		UpdateAvailable: isNewerVersion(rel.TagName, config.Version),
		ReleaseURL:      rel.HTMLURL,
		ReleaseNotes:    rel.Body,
		PublishedAt:     rel.PublishedAt,
		CanSelfUpdate:   binAsset != nil && shaAsset != nil,
	}
	if binAsset != nil {
		res.AssetName = binAsset.Name
	}
	httputil.WriteJSON(w, http.StatusOK, res)
}

func downloadToFile(rawURL, dstPath string, maxBytes int64) error {
	if !isAllowedDownloadURL(rawURL) {
		return fmt.Errorf("disallowed download host")
	}
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "SysDeck/"+config.Version)
	resp, err := dlClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("download failed with status %d", resp.StatusCode)
	}
	if !isAllowedDownloadURL(resp.Request.URL.String()) {
		return fmt.Errorf("redirected to disallowed host")
	}

	f, err := os.OpenFile(dstPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return err
	}
	defer f.Close()

	if _, err := io.Copy(f, io.LimitReader(resp.Body, maxBytes)); err != nil {
		return err
	}
	return f.Sync()
}

func verifySHA256(binPath, shaPath string) error {
	shaBytes, err := os.ReadFile(shaPath)
	if err != nil {
		return err
	}
	fields := strings.Fields(string(shaBytes))
	if len(fields) == 0 || len(fields[0]) != 64 {
		return fmt.Errorf("invalid sha256 file format")
	}
	expected := strings.ToLower(fields[0])

	f, err := os.Open(binPath)
	if err != nil {
		return err
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return err
	}
	actual := hex.EncodeToString(h.Sum(nil))
	if actual != expected {
		return fmt.Errorf("checksum mismatch: got %s, expected %s", actual, expected)
	}
	return nil
}

// HandleApply downloads, verifies, atomically replaces the running binary, and restarts SysDeck (Admin + root).
func HandleApply(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.RequireAdmin(w, r, true); !ok {
		return
	}
	if !updateBusy.TryLock() {
		http.Error(w, "update already in progress", http.StatusConflict)
		return
	}
	defer updateBusy.Unlock()

	rel, err := fetchLatestRelease(true)
	if err != nil {
		http.Error(w, "failed to check release: "+err.Error(), http.StatusBadGateway)
		return
	}
	if !isNewerVersion(rel.TagName, config.Version) {
		httputil.WriteJSON(w, http.StatusOK, map[string]string{
			"status":  "up-to-date",
			"version": config.Version,
		})
		return
	}

	binAsset, shaAsset := findAssets(rel)
	if binAsset == nil || shaAsset == nil {
		http.Error(w, "no release binary/checksum found for "+runtime.GOARCH, http.StatusNotFound)
		return
	}

	exePath, err := os.Executable()
	if err != nil {
		http.Error(w, "failed to locate running binary: "+err.Error(), http.StatusInternalServerError)
		return
	}
	if resolved, err := filepath.EvalSymlinks(exePath); err == nil {
		exePath = resolved
	}

	dir := filepath.Dir(exePath)
	tmpBin := filepath.Join(dir, ".sysdeck-update.tmp")
	tmpSha := filepath.Join(dir, ".sysdeck-update.sha256")
	defer os.Remove(tmpSha)

	if err := downloadToFile(shaAsset.BrowserDownloadURL, tmpSha, 4096); err != nil {
		http.Error(w, "failed to download checksum: "+err.Error(), http.StatusBadGateway)
		return
	}
	if err := downloadToFile(binAsset.BrowserDownloadURL, tmpBin, 256<<20); err != nil {
		_ = os.Remove(tmpBin)
		http.Error(w, "failed to download release binary: "+err.Error(), http.StatusBadGateway)
		return
	}
	if err := verifySHA256(tmpBin, tmpSha); err != nil {
		_ = os.Remove(tmpBin)
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	if err := os.Chmod(tmpBin, 0755); err != nil {
		_ = os.Remove(tmpBin)
		http.Error(w, "chmod failed: "+err.Error(), http.StatusInternalServerError)
		return
	}
	if err := os.Rename(tmpBin, exePath); err != nil {
		_ = os.Remove(tmpBin)
		http.Error(w, "failed to replace binary: "+err.Error(), http.StatusInternalServerError)
		return
	}

	newVer := normalizeVer(rel.TagName)
	httputil.WriteJSON(w, http.StatusOK, map[string]string{
		"status":  "restarting",
		"version": newVer,
	})

	go func() {
		time.Sleep(350 * time.Millisecond)
		if os.Getenv("INVOCATION_ID") != "" {
			_, _ = cmdexec.CombinedOutput(context.Background(), 10*time.Second, "systemctl", "restart", "sysdeck")
			return
		}
		_ = syscall.Exec(exePath, os.Args, os.Environ())
	}()
}
