# MCP DevOps Toolkit

An extensible Model Context Protocol (MCP) server that provides system health monitoring, Docker container management, and developer tooling. Designed to be extended with custom tools for your development workflow.

## Features

### System Monitoring
- **CPU Usage** - Real-time CPU utilization with configurable measurement intervals
- **Memory Usage** - Total, free, and used memory statistics
- **System Info** - Platform, architecture, hostname, uptime, and CPU cores
- **Load Average** - 1, 5, and 15 minute system load averages
- **Disk Usage** - Disk space utilization for any filesystem path
- **Network Stats** - RX/TX bytes per network interface
- **Top Processes** - Highest CPU-consuming processes

### Docker Management
- **List Containers** - View running or all containers with status info
- **Container Stats** - Live CPU, memory, and network stats per container
- **Container Logs** - Tail logs from any container
- **Inspect Container** - Detailed container configuration and state
- **Container Events** - Recent Docker events with filtering
- **List Images** - View all Docker images with size and creation date

## Quick Start

### Prerequisites

- Node.js 18+
- Docker (for Docker-related tools)
- Access to Docker socket (`/var/run/docker.sock`)

### Installation

```bash
# Install dependencies
npm install

# Build the project
npm run build
```

### Usage

#### With Cursor

Add to your Cursor MCP configuration (`~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "devops-toolkit": {
      "command": "node",
      "args": ["/path/to/mcp-devops-toolkit/build/index.js"],
      "env": {
        "DOCKER_SOCKET_PATH": "/var/run/docker.sock"
      }
    }
  }
}
```

#### With Claude Desktop

Add to your Claude Desktop MCP config:

```json
{
  "mcpServers": {
    "devops-toolkit": {
      "command": "node",
      "args": ["/path/to/mcp-devops-toolkit/build/index.js"],
      "env": {
        "DOCKER_SOCKET_PATH": "/var/run/docker.sock"
      }
    }
  }
}
```

#### Standalone (stdio)

```bash
npm start
```

## Available Tools

| Tool | Description | Parameters |
|------|-------------|------------|
| `get_cpu_usage` | Get current CPU usage percentage | `interval` (ms, default: 1000) |
| `get_memory_usage` | Get memory usage statistics | None |
| `get_system_info` | Get basic system information | None |
| `get_load_average` | Get 1/5/15 minute load averages | None |
| `get_disk_usage` | Get disk usage for a path | `path` (default: `/`) |
| `get_network_stats` | Get network RX/TX bytes | `iface` (optional filter) |
| `get_top_processes` | List top CPU processes | `limit` (1-20, default: 5) |
| `list_containers` | List Docker containers | `all`, `status` (running/exited) |
| `get_docker_stats` | Get live stats for a container | `idOrName` (required) |
| `get_docker_logs` | Tail container logs | `idOrName`, `tail`, `stdout`, `stderr` |
| `inspect_container` | Inspect container config | `idOrName` (required) |
| `container_events` | Fetch recent Docker events | `sinceSeconds`, `status` |
| `list_images` | List Docker images | None |

## Extending the Toolkit

This server is designed to be extended. To add new tools:

### 1. Define the Tool Schema

Add your tool to the `ListToolsRequestSchema` handler in `src/index.ts`:

```typescript
{
  name: 'my_custom_tool',
  description: 'Description of what this tool does',
  inputSchema: {
    type: 'object',
    properties: {
      param1: { type: 'string', description: 'Description' },
      param2: { type: 'number', description: 'Description' },
    },
    required: ['param1'],
  },
}
```

### 2. Implement the Tool Handler

Add a case in the `CallToolRequestSchema` handler:

```typescript
case 'my_custom_tool':
  return await this.myCustomTool(request.params.arguments);
```

### 3. Add the Implementation

Add a private method to the `SystemMetricsServer` class:

```typescript
private async myCustomTool(args: MyCustomToolArgs) {
  // Implementation
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ result: 'data' }, null, 2),
      },
    ],
  };
}
```

### Example: Adding a Git Tool

```typescript
// Type definition
type GitStatusArgs = {
  readonly repoPath: string;
};

// In setupToolHandlers()
{
  name: 'git_status',
  description: 'Get git status for a repository',
  inputSchema: {
    type: 'object',
    properties: {
      repoPath: { type: 'string', description: 'Path to git repository' },
    },
    required: ['repoPath'],
  },
}

// In CallToolRequestSchema handler
case 'git_status':
  return await this.gitStatus(request.params.arguments as GitStatusArgs);

// Implementation
private async gitStatus(args: GitStatusArgs) {
  const { stdout } = await execAsync(`cd ${args.repoPath} && git status --porcelain`);
  return {
    content: [{ type: 'text', text: stdout || 'Working tree clean' }],
  };
}
```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DOCKER_SOCKET_PATH` | Path to Docker socket | `/var/run/docker.sock` |

## Development

```bash
# Install dependencies
npm install

# Run in development mode (with ts-node)
npm run dev

# Build for production
npm run build

# Type check without building
npm run lint
```

## Project Structure

```
mcp-devops-toolkit/
├── src/
│   ├── index.ts          # Main server implementation
│   └── configure.json    # MCP configuration template
├── build/                # Compiled output (gitignored)
├── package.json
├── tsconfig.json
└── README.md
```

## License

MIT