/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebShell;

fn load(app: &mut Editor, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	let engine = &mut app.app.engine;
	match Purpose::of(name) {
		Purpose::Session => {
			let missing =
				io::open_session_bytes(engine, name, &bytes).map_err(|e| e.to_string())?;
			if !missing.is_empty() {
				return Err("The session needs its original audio files".into());
			}
		}
		Purpose::Audio => {
			io::import_audio_bytes(engine, name, &bytes, None, None, 0)
				.map_err(|e| e.to_string())?;
		}
		Purpose::Midi => {
			io::import_midi_bytes(engine, &bytes, 0, true).map_err(|e| e.to_string())?;
		}
	}
	engine.mark_clean();
	Ok(())
}

fn encode(app: &mut Editor, _name: &str) -> Result<Vec<u8>, String> {
	let engine = &mut app.app.engine;
	let (bytes, session) = io::session_bundle(engine.session()).map_err(|e| e.to_string())?;
	*engine.session_mut() = session;
	engine.mark_clean();
	Ok(bytes)
}

fn dirty(app: &Editor) -> bool {
	app.app.engine.is_dirty()
}
