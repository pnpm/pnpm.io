import { readPages } from './pages.mjs'
import { createHandler } from './server.mjs'

export default createHandler(readPages())
