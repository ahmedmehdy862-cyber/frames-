/* GET /api/capabilities — tells the admin page how to send an image. */
import { json } from '../_lib/http.js';
import { capabilities } from '../_lib/storage.js';

export async function onRequestGet({ env }) {
  return json(capabilities(env));
}
