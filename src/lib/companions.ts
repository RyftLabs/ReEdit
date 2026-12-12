/* Links and commands for REC (Python) and RECC (browser extension).
 *
 * One place for every download link, so the docs page, the Export dialog and
 * the Settings dialog always point at the same GitHub location.
 */

export const GITHUB_REPO_URL = 'https://github.com/RyftLabs/ReEdit'
export const REC_GITHUB_URL = `${GITHUB_REPO_URL}/tree/main/companion`
export const RECC_GITHUB_URL = `${GITHUB_REPO_URL}/tree/main/recc`
export const REC_PROTOCOL_URL = `${GITHUB_REPO_URL}/blob/main/companion/PROTOCOL.md`
export const REPO_ZIP_URL = `${GITHUB_REPO_URL}/archive/refs/heads/main.zip`

/** The same folders, served from this build, for when GitHub access is blocked. */
export const REC_ZIP_URL = `${import.meta.env.BASE_URL}companions/rec.zip`
export const RECC_ZIP_URL = `${import.meta.env.BASE_URL}companions/recc.zip`

export const REPO_CLONE_COMMAND = `git clone ${GITHUB_REPO_URL}.git
cd ReEdit`

export const COMPANIONS_PATH = '/companions'
export const COMPANIONS_HREF = `#${COMPANIONS_PATH}`

export const REC_START_COMMAND = 'python3 companion/rec.py'
export const MCP_START_COMMAND = 'python3 companion/mcp.py'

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
