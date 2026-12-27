package users

import (
	"bufio"
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"

	"github.com/user/sysdeck/internal/auth"
)

var validNameRe = regexp.MustCompile(`^[a-z_][a-z0-9_-]{0,31}$`)

// SystemUser represents an entry from /etc/passwd.
type SystemUser struct {
	Username string   `json:"username"`
	UID      int      `json:"uid"`
	GID      int      `json:"gid"`
	Comment  string   `json:"comment"`
	HomeDir  string   `json:"home_dir"`
	Shell    string   `json:"shell"`
	Groups   []string `json:"groups"`
	IsSystem bool     `json:"is_system"`
}

// SystemGroup represents an entry from /etc/group.
type SystemGroup struct {
	Name    string   `json:"name"`
	GID     int      `json:"gid"`
	Members []string `json:"members"`
}

// HandleList returns Linux users, groups, and installed shells.
func HandleList(w http.ResponseWriter, r *http.Request) {
	groups := readGroups()
	users := readPasswd(groups)
	shells := readShells()

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"users":  users,
		"groups": groups,
		"shells": shells,
	})
}

type createUserRequest struct {
	Username     string   `json:"username"`
	Password     string   `json:"password"`
	Shell        string   `json:"shell"`
	HomeDir      string   `json:"home_dir"`
	Comment      string   `json:"comment"`
	PrimaryGroup string   `json:"primary_group"`
	Groups       []string `json:"groups"`
	CreateHome   bool     `json:"create_home"`
	NoUserGroup  bool     `json:"no_user_group"`
}

// HandleCreateUser creates a new Linux user (requires Admin/sudo session).
func HandleCreateUser(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	var req createUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	username := strings.TrimSpace(req.Username)
	if !validNameRe.MatchString(username) {
		http.Error(w, "invalid Linux username (lowercase letters, digits, _, -)", http.StatusBadRequest)
		return
	}

	args := make([]string, 0, 12)
	if req.CreateHome {
		args = append(args, "-m")
	}
	if strings.TrimSpace(req.HomeDir) != "" {
		args = append(args, "-d", strings.TrimSpace(req.HomeDir))
	}
	if strings.TrimSpace(req.Shell) != "" {
		args = append(args, "-s", strings.TrimSpace(req.Shell))
	}
	if strings.TrimSpace(req.Comment) != "" {
		args = append(args, "-c", strings.TrimSpace(req.Comment))
	}
	if strings.TrimSpace(req.PrimaryGroup) != "" {
		args = append(args, "-g", strings.TrimSpace(req.PrimaryGroup))
	} else if req.NoUserGroup {
		args = append(args, "-N")
	}
	if len(req.Groups) > 0 {
		cleanGroups := make([]string, 0, len(req.Groups))
		for _, g := range req.Groups {
			if t := strings.TrimSpace(g); t != "" {
				cleanGroups = append(cleanGroups, t)
			}
		}
		if len(cleanGroups) > 0 {
			args = append(args, "-G", strings.Join(cleanGroups, ","))
		}
	}
	args = append(args, username)

	if out, err := exec.Command("useradd", args...).CombinedOutput(); err != nil {
		http.Error(w, "useradd failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if req.Password != "" {
		cmd := exec.Command("chpasswd")
		cmd.Stdin = bytes.NewBufferString(username + ":" + req.Password + "\n")
		if out, err := cmd.CombinedOutput(); err != nil {
			http.Error(w, "user created, but password set failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "created", "username": username})
}

type updateUserRequest struct {
	Username     string   `json:"username"`
	Password     string   `json:"password"`
	Shell        string   `json:"shell"`
	HomeDir      string   `json:"home_dir"`
	Comment      string   `json:"comment"`
	PrimaryGroup string   `json:"primary_group"`
	Groups       []string `json:"groups"`
}

// HandleUpdateUser modifies an existing Linux user via usermod/chpasswd (requires Admin/sudo).
func HandleUpdateUser(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	var req updateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	username := strings.TrimSpace(req.Username)
	if !validNameRe.MatchString(username) {
		http.Error(w, "invalid username", http.StatusBadRequest)
		return
	}

	args := make([]string, 0, 12)
	if strings.TrimSpace(req.Shell) != "" {
		args = append(args, "-s", strings.TrimSpace(req.Shell))
	}
	if strings.TrimSpace(req.HomeDir) != "" {
		args = append(args, "-d", strings.TrimSpace(req.HomeDir))
	}
	args = append(args, "-c", strings.TrimSpace(req.Comment))
	if strings.TrimSpace(req.PrimaryGroup) != "" {
		args = append(args, "-g", strings.TrimSpace(req.PrimaryGroup))
	}
	if req.Groups != nil {
		cleanGroups := make([]string, 0, len(req.Groups))
		for _, g := range req.Groups {
			if t := strings.TrimSpace(g); t != "" {
				cleanGroups = append(cleanGroups, t)
			}
		}
		args = append(args, "-G", strings.Join(cleanGroups, ","))
	}
	args = append(args, username)

	if out, err := exec.Command("usermod", args...).CombinedOutput(); err != nil {
		http.Error(w, "usermod failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	if req.Password != "" {
		cmd := exec.Command("chpasswd")
		cmd.Stdin = bytes.NewBufferString(username + ":" + req.Password + "\n")
		if out, err := cmd.CombinedOutput(); err != nil {
			http.Error(w, "user updated, but password change failed: "+strings.TrimSpace(string(out)), http.StatusInternalServerError)
			return
		}
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "updated", "username": username})
}

// HandleDeleteUser removes a Linux user (requires Admin/sudo session).
func HandleDeleteUser(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	username := strings.TrimSpace(r.URL.Query().Get("username"))
	if username == "" || username == "root" || username == caller.Username {
		http.Error(w, "cannot delete root or currently signed-in user", http.StatusBadRequest)
		return
	}

	args := []string{}
	if r.URL.Query().Get("remove_home") == "true" {
		args = append(args, "-r")
	}
	args = append(args, username)

	if out, err := exec.Command("userdel", args...).CombinedOutput(); err != nil {
		http.Error(w, "userdel failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "deleted"})
}

type createGroupRequest struct {
	Name string `json:"name"`
	GID  string `json:"gid"`
}

// HandleCreateGroup creates a new Linux group (requires Admin/sudo session).
func HandleCreateGroup(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	var req createGroupRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}
	name := strings.TrimSpace(req.Name)
	if !validNameRe.MatchString(name) {
		http.Error(w, "invalid group name", http.StatusBadRequest)
		return
	}

	args := []string{}
	if strings.TrimSpace(req.GID) != "" {
		args = append(args, "-g", strings.TrimSpace(req.GID))
	}
	args = append(args, name)

	if out, err := exec.Command("groupadd", args...).CombinedOutput(); err != nil {
		http.Error(w, "groupadd failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "created", "name": name})
}

// HandleDeleteGroup removes a Linux group (requires Admin/sudo session).
func HandleDeleteGroup(w http.ResponseWriter, r *http.Request) {
	caller, _ := auth.UserFromContext(r.Context())
	if !caller.IsAdmin {
		http.Error(w, "administrative (sudo) access required", http.StatusForbidden)
		return
	}

	name := strings.TrimSpace(r.URL.Query().Get("name"))
	if name == "" || name == "root" || name == "sudo" {
		http.Error(w, "cannot delete protected system group", http.StatusBadRequest)
		return
	}

	if out, err := exec.Command("groupdel", name).CombinedOutput(); err != nil {
		http.Error(w, "groupdel failed: "+strings.TrimSpace(string(out)), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{"status": "deleted"})
}

func readPasswd(groups []SystemGroup) []SystemUser {
	userGroups := make(map[string][]string)
	for _, g := range groups {
		for _, m := range g.Members {
			userGroups[m] = append(userGroups[m], g.Name)
		}
	}

	f, err := os.Open("/etc/passwd")
	if err != nil {
		return nil
	}
	defer f.Close()

	var list []SystemUser
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Split(line, ":")
		if len(fields) < 7 {
			continue
		}
		uid, _ := strconv.Atoi(fields[2])
		gid, _ := strconv.Atoi(fields[3])
		list = append(list, SystemUser{
			Username: fields[0],
			UID:      uid,
			GID:      gid,
			Comment:  fields[4],
			HomeDir:  fields[5],
			Shell:    fields[6],
			Groups:   userGroups[fields[0]],
			IsSystem: uid != 0 && uid < 1000,
		})
	}
	return list
}

func readGroups() []SystemGroup {
	f, err := os.Open("/etc/group")
	if err != nil {
		return nil
	}
	defer f.Close()

	var list []SystemGroup
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Split(line, ":")
		if len(fields) < 4 {
			continue
		}
		gid, _ := strconv.Atoi(fields[2])
		var members []string
		if fields[3] != "" {
			members = strings.Split(fields[3], ",")
		}
		list = append(list, SystemGroup{
			Name:    fields[0],
			GID:     gid,
			Members: members,
		})
	}
	return list
}

func readShells() []string {
	f, err := os.Open("/etc/shells")
	if err != nil {
		return []string{"/bin/bash", "/bin/sh"}
	}
	defer f.Close()

	seen := make(map[string]bool)
	var shells []string
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if seen[line] {
			continue
		}
		if info, err := os.Stat(line); err == nil && !info.IsDir() {
			seen[line] = true
			shells = append(shells, line)
		}
	}
	if len(shells) == 0 {
		return []string{"/bin/bash", "/bin/sh"}
	}
	return shells
}
