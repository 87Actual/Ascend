//! Aircraft owner portal release 1 server binary.

use ascend_owner_portal::{ServerConfig, build_app};
use std::net::SocketAddr;
use std::path::PathBuf;

#[tokio::main]
async fn main() {
    let root = std::env::var("APP_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::current_dir().expect("current dir"));
    let config = ServerConfig::from_root(root);
    let app = build_app(&config).expect("failed to initialize application");

    let addr: SocketAddr = std::env::var("BIND_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:3000".to_string())
        .parse()
        .expect("invalid BIND_ADDR");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    eprintln!("Aircraft owner portal listening on http://{addr}");
    axum::serve(listener, app).await.expect("server error");
}
