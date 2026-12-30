/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebShell;

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	let data = designcraft_engine::cmd::base64_encode(&bytes);
	app.app.run(
		"file.openBytes",
		serde_json::json!({"name":name,"base64":data}),
	)?;
	Ok(())
}

fn encode(app: &mut Editor, _name: &str) -> Result<Vec<u8>, String> {
	let doc = app.app.session.active_mut().ok_or("No active document")?;
	let bytes = designcraft_engine::cmd::to_bytes(&doc.doc).map_err(|e| e.to_string())?;
	doc.saved_revision = doc.revision;
	doc.saved_doc = doc.doc.clone();
	Ok(bytes)
}

fn dirty(app: &Editor) -> bool {
	app.app.session.active().is_some_and(|doc| doc.is_dirty())
}
