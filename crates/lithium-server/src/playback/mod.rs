//! Adaptive playback: decide how a file reaches a client, then serve it as is or through FFmpeg.

pub mod command;
pub mod decide;
pub mod encoders;
pub mod offline;
pub mod session;
