package com.chatapp.chat;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * How often repo rooms are checked. A room is "active" if a member opened its Activity tab, refreshed, or wrote a message
 * (not a system message) within activeHours; "idle" within idleDays; after that it is not checked until someone opens it.
 *
 * @param checkSeconds     active rooms: time between checks (design: 2-3 minutes)
 * @param idleCheckSeconds idle rooms: time between checks
 * @param tickSeconds      how often the job looks for rooms that are due
 * @param roomsPerTick     rooms checked per look: spreads the load, and caps GitHub calls per minute at about 6 times this per tick
 * @param refreshSeconds   a room may be checked on request at most this often
 */
@ConfigurationProperties("repo-activity")
public record RepoActivityProperties(
        @DefaultValue("150") int checkSeconds,
        @DefaultValue("1800") int idleCheckSeconds,
        @DefaultValue("24") int activeHours,
        @DefaultValue("7") int idleDays,
        @DefaultValue("15") int tickSeconds,
        @DefaultValue("5") int roomsPerTick,
        @DefaultValue("60") int refreshSeconds) {}
