package com.chatapp.github;

import java.time.Instant;
import java.util.List;

/**
 * JSON shapes of the repo viewer (snake_case on the wire). Every string that came from GitHub (titles, README, file
 * text, names) is plain text for the website to show as text, never as HTML. Links are built here or checked to start
 * with https://github.com/.
 */
final class Api {

    private Api() {}

    /**
     * What every call returns. stale is true only when GitHub could not be asked (busy, down, or asked us to wait) and
     * data is the saved copy; ageSeconds is how old that copy is ("Updated 10 min ago"). With stale false the data was
     * confirmed with GitHub fetchedAt ago (up to the freshness setting).
     */
    record Result<T>(T data, Instant fetchedAt, long ageSeconds, boolean stale) {}

    record Meta(String fullName, String description, String htmlUrl, String defaultBranch, int stars, int forks,
            String language, String license, List<String> topics, boolean archived, String pushedAt) {}

    /** text is cut at 128 KB characters; truncated says so. format is "markdown" or "text". */
    record Readme(String name, String format, String text, boolean truncated) {}

    record Release(String tag, String name, String publishedAt, boolean prerelease, String htmlUrl) {}

    record Overview(Meta repo, Readme readme, List<String> branches, boolean branchesTruncated, List<Release> releases) {}

    /** type is file, dir, symlink or submodule. size is bytes (files only). */
    record FileEntry(String path, String type, Long size) {}

    record FileList(String branch, List<FileEntry> entries, boolean truncated) {}

    /**
     * kind: text (content is the file's text), binary (not UTF-8 text: no content), too_large (over 1 MB: no content),
     * directory, symlink (target is its path text; never followed) or submodule (url only if it is a github.com link).
     * truncated is true when content is only the start of the file (text over 256 KB).
     */
    record FileView(String path, String branch, String kind, long size, String content, boolean truncated, String target,
            String submoduleUrl, String htmlUrl) {}

    record Pull(int number, String title, String state, boolean draft, boolean merged, String author, String avatarUrl,
            String headBranch, String baseBranch, List<Label> labels, String createdAt, String updatedAt, String htmlUrl) {}

    record Issue(int number, String title, String state, String author, String avatarUrl, List<Label> labels,
            int comments, String createdAt, String updatedAt, String htmlUrl) {}

    record Build(long id, String name, String title, String status, String conclusion, String branch, String event,
            int runNumber, String createdAt, String updatedAt, String htmlUrl) {}

    record Label(String name, String color) {}

    /** hasMore: GitHub has another page after this one. */
    record Page<T>(List<T> items, int page, boolean hasMore) {}

    /** kind: repo, tree, blob, pull or issue. number only for pull and issue. repo is the card's content. */
    record Preview(String kind, Integer number, Meta repo) {}

    /** One of the caller's own public repos, to start a room from. */
    /** A GitHub account from user search; onApp is set when someone here signed in with it. */
    record GitHubPerson(String login, String avatarUrl, String htmlUrl, com.chatapp.profile.PublicProfile onApp) {
        GitHubPerson withOnApp(com.chatapp.profile.PublicProfile p) {
            return new GitHubPerson(login, avatarUrl, htmlUrl, p);
        }
    }

    record UserRepo(String fullName, String name, String description, String htmlUrl, int stars, boolean archived, boolean fork, String pushedAt) {}

    record Day(String date, int count) {}

    record Language(String name, int percent) {}

    /** A person's public GitHub numbers for the profile card. days is the past year, oldest first. */
    record Profile(String login, String htmlUrl, String createdAt, int followers, int publicRepos, int contributionsTotal,
            List<Day> days, List<Language> languages) {}
}
