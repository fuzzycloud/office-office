//! Versioned social queue saves. These records do not publish to external providers.
use super::*;

fn same_intent(saved: &ScheduledPost, requested: &ScheduledPost) -> bool {
    saved.connection_id == requested.connection_id
        && saved.content == requested.content
        && saved.status == requested.status
        && saved.scheduled_at == requested.scheduled_at
}

impl WorkspaceActor {
    pub(super) fn save_post(
        &mut self,
        token: String,
        request: SavePostRequest,
    ) -> Result<SavePostResponse, ConnectError> {
        let actor = self.user(&token)?;
        Self::permit(&actor, "social", true)?;
        let mut post = request.post.ok_or_else(|| bad("post required"))?;
        let current = self.state.posts.iter().find(|saved| saved.id == post.id);

        if let Some(expected) = request.expected_revision {
            if Uuid::parse_str(&post.id).is_err() {
                return Err(bad("guarded post saves require a stable UUID"));
            }
            let next = expected
                .checked_add(1)
                .ok_or_else(|| ConnectError::aborted("post revision limit reached"))?;
            // The ID identifies a creation; (ID, observed revision) identifies a
            // replacement. Only the original actor and exact editable intent can
            // replay its retained receipt, even after a later writer/restart.
            if let Some(saved) = self
                .state
                .post_history
                .iter()
                .find(|saved| saved.id == post.id && saved.revision == next)
            {
                if saved.author_id != actor.id || !same_intent(saved, &post) {
                    return Err(ConnectError::aborted(
                        "post save conflicts with an earlier intent; reload before saving",
                    ));
                }
                return Ok(SavePostResponse {
                    post: Some(saved.clone()).into(),
                    ..Default::default()
                });
            }
            match (expected, current) {
                (0, None) => post.revision = 1,
                (observed, Some(saved)) if observed > 0 && observed == saved.revision => {
                    post.revision = next;
                }
                _ => {
                    return Err(ConnectError::aborted(
                        "post revision conflict; reload before saving",
                    ));
                }
            }
        } else if post.id.is_empty() {
            // Omitted guard retains the legacy server-ID creation contract.
            post.id = id();
            post.revision = 1;
        } else if let Some(saved) = current {
            // Legacy callers remain unconditional writers, but every new event
            // receives a checked version so modern readers can opt into guards.
            post.revision = saved
                .revision
                .checked_add(1)
                .ok_or_else(|| ConnectError::aborted("post revision limit reached"))?;
        } else {
            return Err(bad("unknown post id"));
        }

        required(&post.content, "post content", 3000)?;
        allowed(
            &post.status,
            &["draft", "queued", "needs_review"],
            "post status",
        )?;
        if !self
            .state
            .connections
            .iter()
            .any(|connection| connection.id == post.connection_id)
        {
            return Err(bad("unknown social connection"));
        }
        if (post.status == "queued" || !post.scheduled_at.is_empty())
            && !valid_timestamp(&post.scheduled_at)
        {
            return Err(bad("scheduled time must be ISO 8601"));
        }
        post.author_id = actor.id.clone();
        self.commit_actor(Edit::Post(post.clone()), &actor, "Social draft saved");
        Ok(SavePostResponse {
            post: Some(post).into(),
            ..Default::default()
        })
    }
}

#[cfg(test)]
#[path = "tests/social.rs"]
mod tests;
