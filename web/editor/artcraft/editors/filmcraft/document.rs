/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebApp;

#[wasm_bindgen]
pub fn document_media(name: &str, bytes: Vec<u8>) {
	fs::put(&format!("/{name}"), bytes);
}

fn load(app: &mut WebApp, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	let path = format!("/{name}");
	fs::put(&path, bytes);
	let session = &mut app.app.session;
	if name.to_ascii_lowercase().ends_with(".fcproj") {
		session
			.execute("file.open", json!({"path":path}))
			.map_err(|e| e.to_string())?;
	} else {
		let result = session
			.execute("file.import", json!({"paths": [path]}))
			.map_err(|e| e.to_string())?;
		let item = result["items"][0].as_u64().ok_or_else(|| {
			result["errors"][0]
				.as_str()
				.unwrap_or("Cannot import video")
				.to_owned()
		})?;
		session
			.execute("file.newSequenceFromClip", json!({"items": [item]}))
			.map_err(|e| e.to_string())?;
		session.saved_revision = session.revision;
	}
	Ok(())
}

fn encode(app: &mut WebApp, name: &str) -> Result<Vec<u8>, String> {
	let path = format!("/{name}");
	app.app
		.session
		.execute("file.saveAs", json!({"path":path}))
		.map_err(|e| e.to_string())?;
	fs::mem_bytes(&path)
		.map(|data| data.to_vec())
		.ok_or_else(|| "Missing project data".into())
}

fn dirty(app: &WebApp) -> bool {
	app.app.session.is_dirty()
}
