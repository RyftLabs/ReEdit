/* Links and commands for REC (Python) and RECC (browser extension).
 *
 * One place for every download link, so the docs page, the Export dialog and
 * the Settings dialog always point at the same GitHub location. The ZIPs are
 * release assets, built by tools/release/recc_zip.mjs; nothing is served from
 * this site.
 */

export const GITHUB_REPO_URL = 'https://github.com/RyftLabs/ReEdit'
export const REC_GITHUB_URL = `${GITHUB_REPO_URL}/tree/main/companion`
export const RECC_GITHUB_URL = `${GITHUB_REPO_URL}/tree/main/recc`
export const REC_PROTOCOL_URL = `${GITHUB_REPO_URL}/blob/main/companion/PROTOCOL.md`
export const REPO_ZIP_URL = `${GITHUB_REPO_URL}/archive/refs/heads/main.zip`

/** The version in recc/manifest.json. A new release bumps both together. */
export const RECC_VERSION = '1.0.0'
export const RECC_RELEASE_TAG = `v${RECC_VERSION}`
export const RECC_RELEASE_URL = `${GITHUB_REPO_URL}/releases/tag/${RECC_RELEASE_TAG}`
export const RECC_RELEASES_URL = `${GITHUB_REPO_URL}/releases`
/** The asset the release script uploads: recc-v<version>.zip. */
export const RECC_DOWNLOAD_URL = `${GITHUB_REPO_URL}/releases/download/${RECC_RELEASE_TAG}/recc-v${RECC_VERSION}.zip`

export const REPO_CLONE_COMMAND = `git clone ${GITHUB_REPO_URL}.git
cd ReEdit`

export const COMPANIONS_HREF = '#/companions'

export const REC_START_COMMAND = 'python3 companion/rec.py'
export const MCP_START_COMMAND = 'python3 companion/mcp.py'

/** REC's MCP server, for an agent on the same computer as REC. */
export const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "reedit": {
      "command": "python3",
      "args": ["/path/to/ReEdit/companion/mcp.py"],
      "cwd": "/path/to/ReEdit",
      "env": {}
    }
  }
}`

/** The bridge that lets an agent reach RECC with no Python install. */
export const MCP_BRIDGE_COMMAND = 'node tools/mcp-bridge/bridge.mjs'

export const MCP_BRIDGE_CONFIG_SNIPPET = `{
  "mcpServers": {
    "reedit": {
      "command": "node",
      "args": ["/path/to/ReEdit/tools/mcp-bridge/bridge.mjs"],
      "env": {}
    }
  }
}`

/** The ten tools companion/mcp.py gives an AI agent. */
export const MCP_TOOLS = [
  'reedit_status',
  'project_info',
  'add_text',
  'add_arrow',
  'add_3d_layer',
  'set_camera',
  'set_turntable',
  'render',
  'render_progress',
  'cancel_render',
] as const

/** The same ten tools, through the bridge, with RECC as the renderer. */
export const MCP_BRIDGE_TOOLS = MCP_TOOLS
