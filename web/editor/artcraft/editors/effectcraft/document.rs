/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebApp;

fn load(app: &mut WebApp, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	let path = format!("/{name}");
	files::put(&path, bytes.into());
	app.app
		.session
		.execute("file.open", json!({"path":path}))
		.map_err(|e| e.to_string())?;
	Ok(())
}

fn encode(app: &mut WebApp, name: &str) -> Result<Vec<u8>, String> {
	let path = format!("/{name}");
	files::save_quietly(&path);
	app.app
		.session
		.execute("file.saveAs", json!({"path":path}))
		.map_err(|e| e.to_string())?;
	files::get(&path)
		.map(|data| data.to_vec())
		.ok_or_else(|| "Missing composition data".into())
}

fn dirty(app: &WebApp) -> bool {
	app.app.session.is_dirty()
}
