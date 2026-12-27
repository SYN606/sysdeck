package main

import (
	"embed"
	"io/fs"
)

//go:embed all:ui_dist
var embeddedUI embed.FS

func getUIFS() fs.FS {
	sub, err := fs.Sub(embeddedUI, "ui_dist")
	if err != nil {
		return nil
	}
	return sub
}
