import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { transkribusRequest } from '../services/transkribus.js';
import { handleToolRequest } from '../helpers.js';
import { PathSegmentSchema, UserIdSchema, pathSeg } from '../schemas/common.js';

export function registerAdminTools(server: McpServer): void {
  // 1. POST /admin/index/models
  server.registerTool(
    'transkribus_admin_rebuild_models_index',
    {
      title: 'Rebuild Models Index',
      description: 'Rebuild the search index for all recognition models.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    handleToolRequest(async () => {
      return transkribusRequest('POST', '/admin/index/models');
    })
  );

  // 2. GET /admin/listActiveSessions
  server.registerTool(
    'transkribus_admin_list_sessions',
    {
      title: 'List Active Sessions',
      description: 'List all currently active user sessions.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async () => {
      return transkribusRequest('GET', '/admin/listActiveSessions');
    })
  );

  // 6. GET /admin/reports/{reportType}/{reportTime}
  server.registerTool(
    'transkribus_admin_get_reports',
    {
      title: 'Get Admin Reports',
      description: 'Retrieve administrative reports by type and time period.',
      inputSchema: z.object({
        reportType: PathSegmentSchema.describe('Type of report to retrieve'),
        reportTime: PathSegmentSchema.describe('Time period for the report'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { reportType, reportTime } = params;
      return transkribusRequest('GET', `/admin/reports/${pathSeg(reportType)}/${pathSeg(reportTime)}`);
    })
  );

  // 7. POST /admin/user/auth/{jobImpl}
  server.registerTool(
    'transkribus_admin_authorize_users_for_job',
    {
      title: 'Authorize Users for Job',
      description: 'Authorize specific users to run a job implementation.',
      inputSchema: z.object({
        jobImpl: PathSegmentSchema.describe('Job implementation identifier'),
        userIds: z.array(UserIdSchema).describe('List of user IDs to authorize'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { jobImpl, userIds } = params;
      return transkribusRequest('POST', `/admin/user/auth/${pathSeg(jobImpl)}`, { userIds });
    })
  );

  // 8. GET /admin/user/auth/{jobImpl}/list
  server.registerTool(
    'transkribus_admin_get_job_users',
    {
      title: 'Get Job Authorized Users',
      description: 'List users authorized to run a specific job implementation.',
      inputSchema: z.object({
        jobImpl: PathSegmentSchema.describe('Job implementation identifier'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    handleToolRequest(async (params) => {
      const { jobImpl } = params;
      return transkribusRequest('GET', `/admin/user/auth/${pathSeg(jobImpl)}/list`);
    })
  );
}
