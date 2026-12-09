import cargo from '../../../../Cargo.toml?raw'
import { repoUrl } from './site'

/** The release the site was built for (set by the lithium-production workflow). */
const released = import.meta.env.PUBLIC_LITHIUM_VERSION as string | undefined
/** Outside a release build, the workspace's version. */
export const version = released ?? cargo.match(/^version = "(.+)"/m)?.[1]
/** Its release notes; none until it is released. */
export const releaseNotes = released ? `${repoUrl}/releases/tag/v${released}` : undefined
