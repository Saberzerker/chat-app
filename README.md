# Chat App

A real-time chat application for developers, with one-to-one and group chats, messaging features, and public GitHub repository rooms.

**Try the app:** [Open Chat App](https://chat-app-wheat-eta-jqrauf7x5p.vercel.app/)

## Design Previews

These are design mockups, not screenshots of the current application. See [all design files](docs/Designs/).

| Desktop group chat | Mobile group chat | Repository room |
| --- | --- | --- |
| ![Desktop group chat mockup](docs/Designs/Stage%203-7%20Designs/screenshots/desktop/312-group-chat-ticks-and-typing.png) | ![Mobile group chat mockup](docs/Designs/Stage%203-7%20Designs/screenshots/phone/311-group-chat-ticks-and-typing.png) | ![Repository room mockup](docs/Designs/Stage%203-7%20Designs/screenshots/desktop/505-room-overview.png) |

## Features

- **Messaging:** One-to-one and group conversations, replies, threads, forwards, and mentions.
- **Message status:** Delivered/read receipts, typing indicators, and online presence.
- **Attachments:** Share images, videos, audio, and documents using private file storage.
- **Organization:** Search messages, create chat folders, and archive chats.
- **Synchronization:** Receive live updates across connected devices and recover missed messages after reconnecting.
- **GitHub integration:** Browse public repositories and view repository activity, including pull requests, issues, builds, and releases.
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

![High-level system architecture](diagrams/01-high-level-architecture.png)

See [all system design diagrams](diagrams/).

## Getting Started

Before running the application, configure the required environment variables and Supabase project settings. See [`docs/setup.md`](docs/setup.md) for setup, environment configuration, and local development instructions.

The repository includes a Docker Compose configuration for running the server and its optional supporting services. The web application is in `web/`, and the backend is in `server/`.

## Configuration and Integrations

Depending on which features you want to use, configure the relevant credentials:

- **Supabase:** Project URL, publishable key, and server-side secret key.
- **GitHub:** Optional integration credentials for repository features.
- **Firebase:** Credentials for push notifications.
- **Cloudflare Workers AI:** API token for message translation.

Keep credentials in environment variables or the appropriate Supabase project settings. Do not commit secrets to the repository. Push notifications require Firebase credentials, translation requires a Cloudflare token, and Redis and Kafka can be disabled.

## Testing

The project includes Vitest and Testing Library tests for the web application, server tests, and Playwright browser tests for desktop and mobile viewports. See [`docs/setup.md`](docs/setup.md) for test commands and setup.

## Security and Limitations

- API requests are authenticated by the Spring Boot backend, which checks conversation membership and permissions.
- Browser clients do not access application tables directly.
- Attachments are stored in a private Supabase Storage bucket and accessed through signed links.
- Unsent messages are temporarily stored in the browser's local storage.
- End-to-end encrypted secret chats are not currently implemented.
- The backend is currently designed to run as a single server instance.
- The demonstration deployment depends on the host laptop being online.
- Push notifications and translation require their respective external credentials.
- The application has not yet undergone formal load testing.
- Cold storage and Grafana monitoring are not implemented.

## Project Documentation

- **Initial proposal:** [Chat Application System Design](docs/Chat%20Application%20System%20Design.md) describes the original goals and planned features; not all are implemented.
- **Current implementation:** The code in this repository is the source of truth for what works today.
- **Setup:** Follow the [setup and development guide](docs/setup.md).
- [Instructions for sub-agents](docs/Agents/)
- [Agent conversation history](docs/agent%20conversation/)
- [Design files and prototypes](docs/Designs/)
- [Chat application report (PDF)](docs/Chat-app-report-Makarand-Gokhale.pdf)

## Project Structure

```text
.
├── .claude/agents/          # Agent configuration
├── web/                     # React and TypeScript web application
├── server/                  # Spring Boot backend
├── supabase/migrations/     # Database schema migrations
├── docs/
│   ├── Agents/              # Instructions for sub-agents
│   ├── Designs/             # UI design files, prototypes, and screenshots
│   ├── agent conversation/  # Agent session history
│   ├── Chat Application System Design.md
│   ├── Chat-app-report-Makarand-Gokhale.pdf
│   └── setup.md
├── diagrams/                # System design diagrams
├── docker-compose.yml       # Server and optional services
└── README.md
```

## License

Original source code in this repository is licensed under the [MIT License](LICENSE). Design files, screenshots, fonts, and other third-party assets may have separate terms; see their accompanying notices.
