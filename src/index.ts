#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import Docker from 'dockerode';
import fs from 'fs/promises';
import os from 'os';
import osUtils from 'os-utils';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

type CpuUsageArgs = {
  readonly interval?: number;
};

type ListContainersArgs = {
  readonly all?: boolean;
  readonly status?: 'running' | 'exited';
};

type ContainerStatsArgs = {
  readonly idOrName: string;
};

type ContainerLogsArgs = {
  readonly idOrName: string;
  readonly tail?: number;
  readonly stdout?: boolean;
  readonly stderr?: boolean;
};

type DiskUsageArgs = {
  readonly path?: string;
};

type NetworkStatsArgs = {
  readonly iface?: string;
};

type TopProcessesArgs = {
  readonly limit?: number;
};

type ContainerEventsArgs = {
  readonly sinceSeconds?: number;
  readonly status?: string[];
};

class SystemMetricsServer {
  private server: Server;
  private docker: Docker;

  constructor() {
    this.docker = new Docker({
      socketPath: process.env.DOCKER_SOCKET_PATH || '/var/run/docker.sock',
    });

    this.server = new Server(
      {
        name: 'mcp-devops-toolkit',
        version: '1.0.0',
      },
      {
        capabilities: {
          resources: {},
          tools: {},
        },
      }
    );

    this.setupToolHandlers();

    // Error handling
    this.server.onerror = (error) => console.error('[MCP Error]', error);
    process.on('SIGINT', async () => {
      await this.server.close();
      process.exit(0);
    });
  }

  private setupToolHandlers() {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        {
          name: 'get_cpu_usage',
          description: 'Get current CPU usage percentage',
          inputSchema: {
            type: 'object',
            properties: {
              interval: {
                type: 'number',
                description: 'Measurement interval in milliseconds (default: 1000)',
                minimum: 100,
                maximum: 10000,
              },
            },
            required: [],
          },
        },
        {
          name: 'get_memory_usage',
          description: 'Get current memory usage statistics',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'get_system_info',
          description: 'Get basic system information',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'get_load_average',
          description: 'Get 1/5/15 minute load averages',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
        {
          name: 'get_disk_usage',
          description: 'Get disk usage for a path (default /)',
          inputSchema: {
            type: 'object',
            properties: {
              path: {
                type: 'string',
                description: 'Path to inspect (default /)',
              },
            },
            required: [],
          },
        },
        {
          name: 'get_network_stats',
          description: 'Get network rx/tx bytes, optionally for a single interface',
          inputSchema: {
            type: 'object',
            properties: {
              iface: {
                type: 'string',
                description: 'Interface name to filter (e.g., eth0)',
              },
            },
            required: [],
          },
        },
        {
          name: 'get_top_processes',
          description: 'List top CPU processes',
          inputSchema: {
            type: 'object',
            properties: {
              limit: {
                type: 'number',
                description: 'Number of processes to return (default 5, max 20)',
                minimum: 1,
                maximum: 20,
              },
            },
            required: [],
          },
        },
        {
          name: 'list_containers',
          description: 'List Docker containers (optionally filtered by status)',
          inputSchema: {
            type: 'object',
            properties: {
              all: {
                type: 'boolean',
                description: 'Include stopped containers',
              },
              status: {
                type: 'string',
                enum: ['running', 'exited'],
                description: 'Filter by container status',
              },
            },
            required: [],
          },
        },
        {
          name: 'get_docker_stats',
          description: 'Get live Docker stats snapshot for a container',
          inputSchema: {
            type: 'object',
            properties: {
              idOrName: {
                type: 'string',
                description: 'Container ID or name',
              },
            },
            required: ['idOrName'],
          },
        },
        {
          name: 'get_docker_logs',
          description: 'Tail Docker logs for a container',
          inputSchema: {
            type: 'object',
            properties: {
              idOrName: {
                type: 'string',
                description: 'Container ID or name',
              },
              tail: {
                type: 'number',
                description: 'Lines to fetch (default 200)',
                minimum: 1,
                maximum: 2000,
              },
              stdout: {
                type: 'boolean',
                description: 'Include stdout (default true)',
              },
              stderr: {
                type: 'boolean',
                description: 'Include stderr (default true)',
              },
            },
            required: ['idOrName'],
          },
        },
        {
          name: 'inspect_container',
          description: 'Inspect a Docker container for state and config',
          inputSchema: {
            type: 'object',
            properties: {
              idOrName: {
                type: 'string',
                description: 'Container ID or name',
              },
            },
            required: ['idOrName'],
          },
        },
        {
          name: 'container_events',
          description: 'Fetch recent Docker events (default last 5 minutes)',
          inputSchema: {
            type: 'object',
            properties: {
              sinceSeconds: {
                type: 'number',
                description: 'How far back to fetch events (seconds, default 300)',
                minimum: 1,
                maximum: 86400,
              },
              status: {
                type: 'array',
                items: { type: 'string' },
                description: 'Optional status filters (e.g., start, die)',
              },
            },
            required: [],
          },
        },
        {
          name: 'list_images',
          description: 'List Docker images',
          inputSchema: {
            type: 'object',
            properties: {},
            required: [],
          },
        },
      ],
    }));

    // @ts-ignore
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      switch (request.params.name) {
        case 'get_cpu_usage':
          return await this.getCpuUsage(
            (request.params.arguments as CpuUsageArgs) || {}
          );
        case 'get_memory_usage':
          return await this.getMemoryUsage();
        case 'get_system_info':
          return await this.getSystemInfo();
        case 'get_load_average':
          return await this.getLoadAverage();
        case 'get_disk_usage':
          return await this.getDiskUsage(
            (request.params.arguments as DiskUsageArgs) || {}
          );
        case 'get_network_stats':
          return await this.getNetworkStats(
            (request.params.arguments as NetworkStatsArgs) || {}
          );
        case 'get_top_processes':
          return await this.getTopProcesses(
            (request.params.arguments as TopProcessesArgs) || {}
          );
        case 'list_containers':
          return await this.listContainers(
            (request.params.arguments as ListContainersArgs) || {}
          );
        case 'get_docker_stats':
          return await this.getDockerStats(
            request.params.arguments as ContainerStatsArgs
          );
        case 'get_docker_logs':
          return await this.getDockerLogs(
            request.params.arguments as ContainerLogsArgs
          );
        case 'inspect_container':
          return await this.inspectContainer(
            request.params.arguments as ContainerStatsArgs
          );
        case 'container_events':
          return await this.getContainerEvents(
            (request.params.arguments as ContainerEventsArgs) || {}
          );
        case 'list_images':
          return await this.listImages();
        default:
          throw new McpError(
            ErrorCode.MethodNotFound,
            `Unknown tool: ${request.params.name}`
          );
      }
    });
  }

  private async getCpuUsage(args: CpuUsageArgs) {
    const interval = Math.min(Math.max(args.interval ?? 1000, 100), 10000);

    return await new Promise((resolve) => {
      osUtils.cpuUsage(
        (usage: number) => {
          resolve({
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    cpu_usage_percent: usage * 100,
                    timestamp: new Date().toISOString(),
                    cores: os.cpus().length,
                  },
                  null,
                  2
                ),
              },
            ],
          });
        },
        interval
      );
    });
  }

  private async getMemoryUsage() {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memoryUsagePercent = (usedMem / totalMem) * 100;

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            total_memory_mb: Math.round(totalMem / 1024 / 1024),
            free_memory_mb: Math.round(freeMem / 1024 / 1024),
            used_memory_mb: Math.round(usedMem / 1024 / 1024),
            memory_usage_percent: memoryUsagePercent.toFixed(2),
            timestamp: new Date().toISOString(),
          }, null, 2),
        },
      ],
    };
  }

  private async getSystemInfo() {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            platform: os.platform(),
            architecture: os.arch(),
            hostname: os.hostname(),
            uptime_seconds: os.uptime(),
            load_avg: os.loadavg(),
            cpu_cores: os.cpus().length,
            timestamp: new Date().toISOString(),
          }, null, 2),
        },
      ],
    };
  }

  private async getLoadAverage() {
    const [one, five, fifteen] = os.loadavg();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              load_average_1: Number(one.toFixed(2)),
              load_average_5: Number(five.toFixed(2)),
              load_average_15: Number(fifteen.toFixed(2)),
              timestamp: new Date().toISOString(),
            },
            null,
            2
          ),
        },
      ],
    };
  }

  private async getDiskUsage(args: DiskUsageArgs) {
    const targetPath = args.path || '/';
    try {
      const { stdout } = await execAsync(`df -kP ${targetPath}`);
      const lines = stdout.trim().split('\n');
      const dataLine = lines[1]?.trim();
      if (!dataLine) {
        throw new Error('No disk data returned');
      }

      const parts = dataLine.split(/\s+/);
      const totalKb = Number(parts[1] || 0);
      const usedKb = Number(parts[2] || 0);
      const availKb = Number(parts[3] || 0);
      const usePercentRaw = parts[4] || '0%';
      const usePercent = Number(usePercentRaw.replace('%', ''));

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                path: targetPath,
                total_mb: Math.round(totalKb / 1024),
                used_mb: Math.round(usedKb / 1024),
                available_mb: Math.round(availKb / 1024),
                used_percent: usePercent,
                timestamp: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get disk usage: ${(error as Error).message}`
      );
    }
  }

  private async getNetworkStats(args: NetworkStatsArgs) {
    try {
      const raw = await fs.readFile('/proc/net/dev', 'utf-8');
      const lines = raw.trim().split('\n').slice(2);
      const entries = lines
        .map((line) => line.trim())
        .map((line) => line.replace(/\s+/g, ' '))
        .map((line) => line.split(' '))
        .map((parts) => {
          const iface = parts[0]?.replace(':', '');
          const rxBytes = Number(parts[1] || 0);
          const txBytes = Number(parts[9] || 0);
          return { iface, rxBytes, txBytes };
        })
        .filter((entry) => entry.iface);

      const filtered = args.iface
        ? entries.filter((entry) => entry.iface === args.iface)
        : entries;

      const totalRx = filtered.reduce((sum, entry) => sum + entry.rxBytes, 0);
      const totalTx = filtered.reduce((sum, entry) => sum + entry.txBytes, 0);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                interfaces: filtered,
                total_rx_bytes: totalRx,
                total_tx_bytes: totalTx,
                timestamp: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get network stats: ${(error as Error).message}`
      );
    }
  }

  private async getTopProcesses(args: TopProcessesArgs) {
    const limit = Math.min(Math.max(args.limit ?? 5, 1), 20);
    try {
      const { stdout } = await execAsync(
        `ps -eo pid,comm,pcpu,pmem --sort=-pcpu | head -n ${limit + 1}`
      );
      const lines = stdout.trim().split('\n');
      const entries = lines.slice(1).map((line) => {
        const parts = line.trim().split(/\s+/);
        const pid = Number(parts[0] || 0);
        const command = parts[1] || '';
        const cpu = Number(parts[2] || 0);
        const mem = Number(parts[3] || 0);
        return { pid, command, cpu_percent: cpu, mem_percent: mem };
      });

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                processes: entries,
                timestamp: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get top processes: ${(error as Error).message}`
      );
    }
  }

  private async listContainers(args: ListContainersArgs) {
    const containers = await this.docker.listContainers({ all: args.all ?? false });
    const filtered = args.status
      ? containers.filter((container) =>
          args.status === 'running'
            ? container.State === 'running'
            : container.State !== 'running'
        )
      : containers;

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            filtered.map((container) => ({
              id: container.Id.slice(0, 12),
              names: container.Names,
              image: container.Image,
              state: container.State,
              status: container.Status,
              created: container.Created,
            })),
            null,
            2
          ),
        },
      ],
    };
  }

  private async getDockerStats(args: ContainerStatsArgs) {
    if (!args?.idOrName) {
      throw new McpError(ErrorCode.InvalidParams, 'idOrName is required');
    }

    try {
      const container = this.docker.getContainer(args.idOrName);
      const stats = await container.stats({ stream: false });

      const cpuDelta =
        (stats.cpu_stats?.cpu_usage?.total_usage ?? 0) -
        (stats.precpu_stats?.cpu_usage?.total_usage ?? 0);
      const sysDelta =
        (stats.cpu_stats?.system_cpu_usage ?? 0) -
        (stats.precpu_stats?.system_cpu_usage ?? 0);
      const onlineCpus = stats.cpu_stats?.online_cpus ?? 0;
      const cpuPercent =
        sysDelta > 0 ? (cpuDelta / sysDelta) * onlineCpus * 100 : 0;

      const memoryUsage = stats.memory_stats?.usage ?? 0;
      const memoryLimit = stats.memory_stats?.limit ?? 0;
      const memoryPercent =
        memoryLimit > 0 ? (memoryUsage / memoryLimit) * 100 : 0;

      const networks = stats.networks || {};
      const netRx = Object.values(networks).reduce(
        (sum, net: any) => sum + (net?.rx_bytes ?? 0),
        0
      );
      const netTx = Object.values(networks).reduce(
        (sum, net: any) => sum + (net?.tx_bytes ?? 0),
        0
      );

      const statsId = (stats as any)?.id as string | undefined;
      const statsName = (stats as any)?.name as string | undefined;

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                id:
                  statsId?.slice(0, 12) ??
                  args.idOrName?.toString().slice(0, 12),
                name: statsName ?? args.idOrName,
                cpu_percent: Number(cpuPercent.toFixed(2)),
                memory_bytes: memoryUsage,
                memory_limit_bytes: memoryLimit,
                memory_percent: Number(memoryPercent.toFixed(2)),
                net_rx_bytes: netRx,
                net_tx_bytes: netTx,
                timestamp: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get docker stats: ${(error as Error).message}`
      );
    }
  }

  private async getDockerLogs(args: ContainerLogsArgs) {
    if (!args?.idOrName) {
      throw new McpError(ErrorCode.InvalidParams, 'idOrName is required');
    }

    const safeTail = Math.min(Math.max(args.tail ?? 200, 1), 2000);
    const stdout = args.stdout !== false;
    const stderr = args.stderr !== false;

    try {
      const container = this.docker.getContainer(args.idOrName);
      const logs = await container.logs({
        stdout,
        stderr,
        tail: safeTail,
        timestamps: true,
      });

      return {
        content: [
          {
            type: 'text',
            text: logs.toString('utf-8'),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get docker logs: ${(error as Error).message}`
      );
    }
  }

  private async inspectContainer(args: ContainerStatsArgs) {
    if (!args?.idOrName) {
      throw new McpError(ErrorCode.InvalidParams, 'idOrName is required');
    }

    try {
      const container = this.docker.getContainer(args.idOrName);
      const info = await container.inspect();

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                id: info.Id?.slice(0, 12),
                name: info.Name,
                state: info.State,
                config: {
                  image: info.Config?.Image,
                  cmd: info.Config?.Cmd,
                  env: info.Config?.Env,
                  labels: info.Config?.Labels,
                  working_dir: info.Config?.WorkingDir,
                },
                mounts: info.Mounts,
                network_settings: info.NetworkSettings,
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to inspect container: ${(error as Error).message}`
      );
    }
  }

  private async getContainerEvents(args: ContainerEventsArgs) {
    const sinceSeconds = Math.min(Math.max(args.sinceSeconds ?? 300, 1), 86400);
    const now = Math.floor(Date.now() / 1000);
    const since = now - sinceSeconds;
    const filters: Record<string, string[]> | undefined = args.status
      ? { event: args.status }
      : undefined;

    try {
      const stream = await this.docker.getEvents({
        since,
        until: now,
        filters,
      });

      const events: any[] = [];
      const content = await new Promise<string>((resolve, reject) => {
        let data = '';
        stream.on('data', (chunk) => {
          data += chunk.toString('utf-8');
          const lines = data.split('\n');
          data = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              events.push(JSON.parse(line));
            } catch {
              // ignore malformed lines
            }
          }
        });
        stream.on('end', () => resolve(''));
        stream.on('error', reject);
      });
      void content;

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                events,
                window_seconds: sinceSeconds,
                timestamp: new Date().toISOString(),
              },
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to get container events: ${(error as Error).message}`
      );
    }
  }

  private async listImages() {
    try {
      const images = await this.docker.listImages();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              images.map((image) => ({
                id: image.Id?.slice(0, 12),
                repo_tags: image.RepoTags,
                size_bytes: image.Size,
                created: image.Created,
              })),
              null,
              2
            ),
          },
        ],
      };
    } catch (error) {
      throw new McpError(
        ErrorCode.InternalError,
        `Failed to list images: ${(error as Error).message}`
      );
    }
  }

  async run() {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('System Metrics MCP server running on stdio');
  }
}

const server = new SystemMetricsServer();
server.run().catch(console.error);