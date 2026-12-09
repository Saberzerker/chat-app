# Chat App

A real-time chat application with one-to-one and group conversations, message history, read receipts, media sharing, presence, and multi-device synchronization. It also includes repository rooms for GitHub activity and optional message translation.

## Features

- **Messaging:** One-to-one and group conversations, replies, threads, forwards, and mentions.
- **Message status:** Delivered/read receipts, typing indicators, and online presence.
- **Attachments:** Share images, videos, audio, and documents using private file storage.
- **Organization:** Search conversations, create chat folders, and archive chats.
- **Synchronization:** Receive live updates across connected devices and recover missed messages after reconnecting.
- **GitHub integration:** View repository activity, including pull requests, issues, builds, and releases.
- **Additional features:** Optional message translation, formatted code snippets, and demo sandboxes.

## Technology Stack

| Area | Technology |
| --- | --- |
| Web application | React, TypeScript, Vite |
| Backend | Java 21, Spring Boot 4 |
| Database and authentication | Supabase Postgres, Supabase Auth |
| Live updates | Supabase Realtime |
| File storage | Supabase Storage |
| Optional cache and event processing | Redis, Kafka |
| Push notifications | Firebase Cloud Messaging |
| Hosting | Vercel (web application), Docker Compose (server and optional services) |
| Testing and CI | Vitest, Testing Library, Playwright, GitHub Actions |

## Architecture

The application uses a web client and a Spring Boot backend, with Supabase providing authentication, persistent data, real-time delivery, and file storage.

Messages are persisted in Postgres before live events are broadcast. The browser subscribes to private Realtime channels and uses REST endpoints to send messages and retrieve missed updates. Redis and Kafka are optional supporting services; the core messaging flow does not depend on them.

## Getting Started

Before running the application, configure the required environment variables and Supabase project settings.

For the current setup instructions, environment configuration, and local development steps, see:

- [`docs/setup.md`](docs/setup.md)

The repository includes a Docker Compose configuration for running the server and its optional supporting services. The web application is located in `web/`, and the backend is located in `server/`.

## Configuration and Integrations

Depending on which features you want to use, configure the relevant credentials:

- **Supabase:** Project URL, publishable key, and server-side secret key.
- **GitHub:** GitHub integration credentials for repository features.
- **Firebase:** Firebase credentials for push notifications.
- **Cloudflare Workers AI:** API token for message translation.

Keep credentials in environment variables or the appropriate Supabase project settings. Do not commit secrets to the repository or include them in chat messages, logs, or documentation.

Some integrations are optional. Push notifications require Firebase credentials, and translation requires a Cloudflare token. Redis and Kafka can also be disabled.

## Testing

The project includes:

- **Vitest and Testing Library** for web application tests.
- **Server tests** for backend behaviour.
- **Playwright** for browser-based end-to-end tests, including desktop and mobile viewport sizes.

Run the test commands documented in the repository setup and development instructions.

## Security Notes

- API requests are authenticated by the Spring Boot backend.
- Conversation membership and permissions are checked by the server.
- Browser clients do not access application tables directly.
- Attachments are stored in a private Supabase Storage bucket and accessed through signed links.
- Unsent messages are temporarily stored in the browser's local storage.
- End-to-end encrypted secret chats are not currently implemented.

## Project Structure

```text
.
├── web/                    # React and TypeScript web application
├── server/                 # Spring Boot backend
├── supabase/
│   └── migrations/         # Database schema migrations
├── docs/
│   └── setup.md            # Setup and development instructions
├── diagrams/               # System design diagrams
├── docker-compose.yml      # Server and optional services
└── README.md
```

## Current Limitations

- The backend is currently designed to run as a single server instance.
- The demonstration deployment depends on the host laptop being online.
- Push notifications and translation require their respective external credentials.
- The application has not yet undergone formal load testing.
- End-to-end encrypted secret chats, cold storage, and Grafana monitoring are not implemented.

## License

Add the project's license and usage terms here before distributing the application.
