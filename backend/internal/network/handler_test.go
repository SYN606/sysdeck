package network

import (
	"reflect"
	"testing"
)

func TestSplitEscapedColon(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want []string
	}{
		{
			name: "plain fields",
			in:   "eth0:ethernet:connected:Wired",
			want: []string{"eth0", "ethernet", "connected", "Wired"},
		},
		{
			name: "escaped colon",
			in:   `*:Home\:WiFi:82:WPA2`,
			want: []string{"*", "Home:WiFi", "82", "WPA2"},
		},
		{
			name: "empty and trailing fields",
			in:   "::WPA2:",
			want: []string{"", "", "WPA2", ""},
		},
		{
			name: "escaped backslash before delimiter",
			in:   `a\\:b`,
			want: []string{`a\`, "b"},
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := splitEscapedColon(tc.in)
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("splitEscapedColon(%q) = %#v, want %#v", tc.in, got, tc.want)
			}
		})
	}
}
