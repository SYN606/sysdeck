SHELL := /bin/bash
APP_NAME := sysdeck
BIN_DIR := bin

.PHONY: all build build-frontend build-backend dev-backend dev-frontend clean

all: build

build-frontend:
	cd frontend && npm ci && npm run build
	rm -rf backend/cmd/server/ui_dist
	cp -r frontend/dist backend/cmd/server/ui_dist

build-backend:
	mkdir -p $(BIN_DIR)
	cd backend && CGO_ENABLED=1 go build -ldflags="-s -w" -o ../$(BIN_DIR)/$(APP_NAME) ./cmd/server

build: build-frontend build-backend

dev-backend:
	cd backend && CGO_ENABLED=1 go run ./cmd/server

dev-frontend:
	cd frontend && npm run dev

clean:
	rm -rf $(BIN_DIR) frontend/dist backend/cmd/server/ui_dist
