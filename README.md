# Chat App

A real-time chat application with one-to-one and group conversations, message history, read receipts, media sharing, presence, and multi-device synchronization. It also includes public GitHub repository rooms and optional message translation.

**Try the app:** [Open Chat App](https://chat-app-wheat-eta-jqrauf7x5p.vercel.app/)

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

## Getting Started

Before running the application, configure the required environment variables and Supabase project settings. See [`docs/setup.md`](docs/setup.md) for setup, environment configuration, and local development instructions.

The repository includes a Docker Compose configuration for running the server and its optional supporting services. The web application is in `web/`, and the backend is in `server/`.

## Configuration and Integrations

Depending on which features you want to use, configure the relevant credentials:

- **Supabase:** Project URL, publishable key, and server-side secret key.
- **GitHub:** Optional integration credentials for repository features.
- **Firebase:** Credentials for push notifications.
- **Cloudflare Workers AI:** API token for message translation.

Keep credentials in environment variables or the appropriate Supabase project settings. Do not commit secrets to the repository. Some integrations are optional: push notifications require Firebase credentials, translation requires a Cloudflare token, and Redis and Kafka can be disabled.

## Testing

The project includes Vitest and Testing Library tests for the web application, server tests, and Playwright browser tests for desktop and mobile viewports. See [`docs/setup.md`](docs/setup.md) for the documented test commands and setup.

## Security Notes

- API requests are authenticated by the Spring Boot backend.
- Conversation membership and permissions are checked by the server.
- Browser clients do not access application tables directly.
- Attachments are stored in a private Supabase Storage bucket and accessed through signed links.
- Unsent messages are temporarily stored in the browser's local storage.
- End-to-end encrypted secret chats are not currently implemented.

## Design previews

These images are UI design mockups, not screenshots of the current application. See [all design files](docs/designs/) for desktop and mobile screens.

| Desktop group chat | Mobile group chat | Repo room |
| --- | --- | --- |
| ![Desktop group chat mockup](docs/designs/dev-chat-app-stage-3-to-7-handoff/screenshots/desktop/312-group-chat-ticks-and-typing.png) | ![Mobile group chat mockup](docs/designs/dev-chat-app-stage-3-to-7-handoff/screenshots/phone/311-group-chat-ticks-and-typing.png) | ![Repo room mockup](docs/designs/dev-chat-app-stage-3-to-7-handoff/screenshots/desktop/505-room-overview.png) |

## Architecture

![High-level system architecture](diagrams/01-high-level-architecture.png)

See [all system design diagrams](diagrams/).

## Project Documentation

- **Initial proposal:** [Chat Application System Design](docs/Chat%20Application%20System%20Design.md) describes the original goals and planned features; not all of them are implemented.
- **Current implementation:** The code in this repository is the source of truth for what works today. The [architecture diagram](diagrams/01-high-level-architecture.png) gives a high-level overview.
- **Setup:** Follow the [setup guide](docs/setup.md) to configure and run the project.
- [Instructions for sub-agents](docs/Agents/)
- [System design diagrams](diagrams/)
- [Agent conversation history](docs/agent%20conversation/)
- [Chat application report (PDF)](docs/Chat-app-report-Makarand-Gokhale.pdf)
- [Design files](docs/Designs/)

## License

Original source code in this repository is licensed under the [MIT License](LICENSE). Design files, screenshots, fonts, and other third-party assets may have separate terms; see their accompanying notices.

## Project Structure

```text
.
├── .claude/agents/          # Agent configuration
├── web/                     # React and TypeScript web application
├── server/                  # Spring Boot backend
├── supabase/migrations/     # Database schema migrations
├── docs/
│   ├── Agents/              # Instructions for sub-agents
│   ├── agent conversation/  # Agent session history
│   ├── Chat Application System Design.md
│   ├── designs/               # UI design files, prototypes, and screenshots
│   └── setup.md
├── diagrams/                # System design diagrams
├── docker-compose.yml       # Server and optional services
└── README.md
