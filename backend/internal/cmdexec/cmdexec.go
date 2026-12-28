package cmdexec

import (
	"bytes"
	"context"
	"os/exec"
	"time"
)

// DefaultTimeout is the standard upper bound for system CLI calls.
const DefaultTimeout = 20 * time.Second

// Output runs name with args under a timeout context and returns stdout.
func Output(ctx context.Context, timeout time.Duration, name string, args ...string) ([]byte, error) {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return exec.CommandContext(cctx, name, args...).Output()
}

// CombinedOutput runs name with args under a timeout context and returns stdout+stderr.
func CombinedOutput(ctx context.Context, timeout time.Duration, name string, args ...string) ([]byte, error) {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	return exec.CommandContext(cctx, name, args...).CombinedOutput()
}

// CombinedOutputWithStdin runs name with args and stdin under a timeout context.
func CombinedOutputWithStdin(ctx context.Context, timeout time.Duration, stdin, name string, args ...string) ([]byte, error) {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	cmd := exec.CommandContext(cctx, name, args...)
	cmd.Stdin = bytes.NewBufferString(stdin)
	return cmd.CombinedOutput()
}
