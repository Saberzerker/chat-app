package com.chatapp.github;

/** An answer the repo viewer cannot give. The code is what the website switches on; the text is for logs only. */
public class GitHubFailure extends RuntimeException {

    private final int status;
    private final String code;
    private final long retryAfter;

    private GitHubFailure(int status, String code, long retryAfter) {
        super(code, null, false, false);
        this.status = status;
        this.code = code;
        this.retryAfter = retryAfter;
    }

    /** Bad owner, repo, branch, path, page or link. */
    static GitHubFailure invalid() {
        return new GitHubFailure(400, "invalid_request", 0);
    }

    /** Private, missing, renamed away, blocked: all look the same to the user. */
    static GitHubFailure repoNotFound() {
        return new GitHubFailure(404, "repo_not_found", 0);
    }

    /** The repo is public but this branch, file or list is not there. */
    static GitHubFailure notFound() {
        return new GitHubFailure(404, "not_found", 0);
    }

    /** GitHub's answer is over our size limit. Permanent for this request, so waiting does not help. */
    static GitHubFailure tooLarge() {
        return new GitHubFailure(422, "too_large", 0);
    }

    /** This user asked GitHub for too much; the shared limit is protected. */
    static GitHubFailure slowDown(long seconds) {
        return new GitHubFailure(429, "rate_limited", Math.max(1, seconds));
    }

    /** GitHub is busy, down or told us to wait, and there is no saved copy. */
    static GitHubFailure tryLater(long seconds) {
        return new GitHubFailure(503, "github_unavailable", Math.min(3600, Math.max(1, seconds)));
    }

    public int status() {
        return status;
    }

    public String code() {
        return code;
    }

    /** Seconds to wait; 0 when waiting does not help. */
    public long retryAfter() {
        return retryAfter;
    }
}
