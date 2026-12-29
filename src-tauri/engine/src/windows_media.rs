//! Reads what only Windows' own decoders can, such as WMA.
//!
//! Some editions of Windows come without them, and the player has to start there too. So they're
//! looked for when they're needed, and not linked to.

use std::{ffi::c_void, mem::transmute, os::windows::ffi::OsStrExt, path::Path, sync::OnceLock};

use anyhow::{anyhow, bail, ensure, Context, Result};
use windows::{
    core::{s, w, Interface, GUID, HRESULT, PCSTR, PCWSTR},
    Win32::{
        Foundation::PROPERTYKEY,
        Media::MediaFoundation::*,
        System::{
            Com::{CoInitializeEx, CoTaskMemFree, StructuredStorage::{PropVariantToStringAlloc, PropVariantToUInt64, PROPVARIANT}, COINIT_MULTITHREADED},
            LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32},
        },
        UI::Shell::PropertiesSystem::IPropertyStore,
    },
};

use crate::{
    decode::{not_too_long, About},
    rarer::sides,
    Frame,
};

type Startup = unsafe extern "system" fn(u32, u32) -> HRESULT;
type NewType = unsafe extern "system" fn(*mut *mut c_void) -> HRESULT;
type NewReader = unsafe extern "system" fn(PCWSTR, *mut c_void, *mut *mut c_void) -> HRESULT;

#[derive(Clone, Copy)]
struct Library {
    new_type: NewType,
    new_reader: NewReader,
}

const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
const FILE: u32 = MF_SOURCE_READER_MEDIASOURCE.0 as u32;
const TITLE: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xf29f85e0_4ff9_1068_ab91_08002b27b3d9), pid: 2 };
const ARTIST: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0x56a3372e_ce9c_11d2_9f0e_006097c686f6), pid: 2 };

fn library() -> Result<Library> {
    static LIBRARY: OnceLock<Option<Library>> = OnceLock::new();
    // SAFETY: the types are those in Windows' own headers, and the libraries are never let go of.
    let find = || unsafe {
        let from = |file: PCWSTR, name: PCSTR| GetProcAddress(LoadLibraryExW(file, None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?, name);
        let startup: Startup = transmute(from(w!("mfplat.dll"), s!("MFStartup"))?);
        let new_type: NewType = transmute(from(w!("mfplat.dll"), s!("MFCreateMediaType"))?);
        let new_reader: NewReader = transmute(from(w!("mfreadwrite.dll"), s!("MFCreateSourceReaderFromURL"))?);
        startup(MF_VERSION, MFSTARTUP_LITE).is_ok().then_some(Library { new_type, new_reader })
    };
    LIBRARY.get_or_init(find).context("This copy of Windows can't play this type of file")
}

fn open(path: &Path) -> Result<(Library, IMFSourceReader)> {
    // It has to be told the whole path.
    let path = std::path::absolute(path)?;
    ensure!(path.is_file(), "The file couldn't be opened");
    let name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: `name` ends with a nought and outlasts the call, and what's made is only used if it worked.
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED); // it may have been done already
        let library = library()?;
        let mut made = std::ptr::null_mut();
        (library.new_reader)(PCWSTR(name.as_ptr()), std::ptr::null_mut(), &mut made).ok().context("This type of audio file isn't supported")?;
        Ok((library, IMFSourceReader::from_raw(made)))
    }
}

pub fn decode(path: &Path) -> Result<(Vec<Frame>, u32)> {
    let (library, reader) = open(path)?;
    // SAFETY: a buffer is only read while it's locked, and only as far as it says it goes.
    unsafe {
        let mut made = std::ptr::null_mut();
        (library.new_type)(&mut made).ok()?;
        let wanted = IMFMediaType::from_raw(made);
        wanted.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
        wanted.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_Float)?;
        reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)?;
        reader.SetStreamSelection(AUDIO, true).map_err(|_| anyhow!("No playable audio was found in this file"))?;
        reader.SetCurrentMediaType(AUDIO, None, &wanted).map_err(|_| anyhow!("This type of audio file isn't supported"))?;
        let shape = || -> Result<(u32, usize)> {
            let now = reader.GetCurrentMediaType(AUDIO)?;
            Ok((now.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND)?, now.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS)? as usize))
        };
        let (mut rate, mut channels) = shape()?;
        let mut frames = Vec::new();
        let mut sound: Vec<f32> = Vec::new();
        loop {
            let (mut flags, mut sample) = (0, None);
            let read = reader.ReadSample(AUDIO, 0, None, Some(&mut flags), None, Some(&mut sample));
            if read.is_err() || flags & MF_SOURCE_READERF_ERROR.0 as u32 != 0 {
                break; // a cut-off file still has a playable part
            }
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 {
                (rate, channels) = shape()?;
            }
            if let Some(sample) = sample {
                let buffer = sample.ConvertToContiguousBuffer()?;
                let (mut start, mut len) = (std::ptr::null_mut(), 0);
                buffer.Lock(&mut start, None, Some(&mut len))?;
                sound.clear();
                sound.extend(std::slice::from_raw_parts(start, len as usize).chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])));
                buffer.Unlock()?;
                frames.extend(sides(&sound, channels));
                not_too_long(frames.len(), rate)?;
            }
            if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                break;
            }
        }
        if rate == 0 || frames.is_empty() {
            bail!("No playable audio was found in this file");
        }
        Ok((frames, rate))
    }
}

pub fn about(path: &Path) -> Result<About> {
    let (_, reader) = open(path)?;
    let mut about = About::default();
    // SAFETY: the text is copied before it's handed back, and a missing answer is only left out.
    unsafe {
        if let Ok(length) = reader.GetPresentationAttribute(FILE, &MF_PD_DURATION) {
            // It counts in ten-millionths of a second.
            about.seconds = PropVariantToUInt64(&length).ok().map(|n| n as f64 / 1e7).filter(|s| *s > 0.0);
        }
        let mut made = std::ptr::null_mut();
        if reader.GetServiceForStream(FILE, &MF_PROPERTY_HANDLER_SERVICE, &IPropertyStore::IID, &mut made).is_ok() && !made.is_null() {
            let store = IPropertyStore::from_raw(made);
            (about.title, about.artist) = (text(store.GetValue(&TITLE)), text(store.GetValue(&ARTIST)).map(once));
        }
    }
    Ok(about)
}

unsafe fn text(value: windows::core::Result<PROPVARIANT>) -> Option<String> {
    let made = PropVariantToStringAlloc(&value.ok()?).ok()?;
    let text = made.to_string().ok();
    CoTaskMemFree(Some(made.0 as _));
    text.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty())
}

/// The artist is a list, and one that's kept in two places in the file is in it twice.
fn once(artists: String) -> String {
    let mut all: Vec<&str> = Vec::new();
    for artist in artists.split("; ") {
        if !all.contains(&artist) {
            all.push(artist);
        }
    }
    all.join("; ")
}
