// @ts-nocheck Supabase provides the Deno and npm: module types at deploy time.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { LEVEL_BY_ID } from '../../../levels/index.ts'
import { validateSubmission } from '../../validator.ts'

Deno.serve(async (request: Request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const body = await request.json()
  const level = LEVEL_BY_ID.get(body.descriptor?.levelId)
  if (!level) return Response.json({ error: 'Unknown level' }, { status: 400 })
  const result = validateSubmission(level, body.descriptor, body.metrics)
  if (!result.accepted) return Response.json(result, { status: 422 })
  const supabase = createClient(Deno.env.get('SUPABASE_URL'), Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))
  const { error } = await supabase.from('solutions').upsert({
    device_id: body.deviceId, level_id: level.id, kind: body.kind ?? 'best', descriptor: body.descriptor,
    ...result.metrics, state_hash: result.stateHash
  }, { onConflict: 'device_id,level_id,kind' })
  return error ? Response.json({ error: error.message }, { status: 500 }) : Response.json(result)
})
