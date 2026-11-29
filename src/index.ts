import { createServer } from './server.ts'

const port = Number(process.env.PORT ?? 3000)
const server = createServer()

server.listen(port, '127.0.0.1', () => {
  const addr = server.address()
  const actualPort = typeof addr === 'object' && addr !== null ? addr.port : port
  console.log(`Event RSVP server listening on http://127.0.0.1:${actualPort}`)
})
