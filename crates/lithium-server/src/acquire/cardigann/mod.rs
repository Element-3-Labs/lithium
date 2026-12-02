//! Sites run from Cardigann definitions (the YAML format Jackett and Prowlarr use): a generic
//! engine with no site knowledge. Definitions come from a source the admin sets; none ship here.

pub mod definition;
pub mod filters;
pub mod select;
pub mod site;
pub mod template;
