/* SPDX-License-Identifier: MIT */

vswork_artcraft::document!();

type Editor = WebApp;

fn load(app: &mut WebApp, name: &str, bytes: Vec<u8>) -> Result<(), String> {
	use crate::backup;
	if name.to_ascii_lowercase().ends_with(".lightcraft") {
		let len = bytes.len() as u64;
		let read = |offset: u64, size: u64| -> Result<&[u8], String> {
			if offset > len || size > len - offset {
				return Err("Truncated LightCraft backup".into());
			}
			Ok(&bytes[offset as usize..(offset + size) as usize])
		};
		let (offset, size) =
			backup::find_central(&bytes[(len - backup::tail_len(len)) as usize..])?;
		let entries = backup::parse_central(read(offset, size)?)?;
		let files = Files::default();
		for (key, entry) in backup::restore_plan(&entries, "library", len)? {
			let offset = backup::data_offset(entry, read(entry.header, 30)?)?;
			let data = read(offset, entry.size)?;
			backup::verify(entry, data)?;
			if let Some(file) = key.strip_prefix("library/") {
				files.preload(file, data.to_vec());
			} else if let Some(hash) = key.strip_prefix("originals/") {
				if app.original.is_some() {
					return Err("Expected one photo".into());
				}
				backup::verify_original(entry, hash, data)?;
				let original: Arc<[u8]> = data.into();
				app.originals.insert(hash, original.clone());
				app.original = Some((entry.name.clone(), original));
			}
		}
		if app.original.is_none() {
			return Err("Missing original photo".into());
		}
		let stores = LibraryStores {
			dir: "browser:memory/library".into(),
			catalog: Box::new(files.store()),
			files: Box::new(files.store()),
			on_disk: false,
		};
		app.app
			.session
			.open_library_in(stores, false)
			.map_err(|e| e.to_string())?;
		app.files = files;
	} else {
		let hash = content_hash(&bytes);
		let data: Arc<[u8]> = bytes.into();
		app.originals.added(name, &hash, data.clone());
		let paths = app.originals.take_pending();
		app.app
			.run("library.import", json!({"paths":paths}))
			.map_err(|e| e.to_string())?;
		app.original = Some((backup::original_entry(&hash, name), data));
	}
	if app.app.session.catalog.len() != 1 {
		return Err("Expected one photo".into());
	}
	app.saved = app.app.session.commits();
	Ok(())
}

fn encode(app: &mut WebApp, _name: &str) -> Result<Vec<u8>, String> {
	if let Some(error) = crate::backup::unsaved_refusal(app.app.session.unsaved()) {
		return Err(error);
	}
	let (name, data) = app.original.as_ref().ok_or("Missing original photo")?;
	app.app.session.save_view();
	let mut zip = crate::backup::ZipWriter::default();
	let mut bytes = zip.entry(name, data)?;
	bytes.extend_from_slice(data);
	for file in crate::files::LIBRARY_FILES {
		if let Some(data) = app.files.get(file) {
			bytes.extend(zip.entry(&format!("library/{file}"), &data)?);
			bytes.extend(data);
		}
	}
	bytes.extend(zip.finish()?);
	app.saved = app.app.session.commits();
	Ok(bytes)
}

fn dirty(app: &WebApp) -> bool {
	app.saved != app.app.session.commits()
}
