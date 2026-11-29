use super::*;

impl WorkspaceActor {
    pub(super) fn get_member_as(
        &self,
        actor: &Principal,
        id: &str,
    ) -> Result<Member, ConnectError> {
        Self::permit(actor, "team", false)?;
        self.state
            .members
            .iter()
            .find(|member| member.id == id)
            .cloned()
            .map(display_member)
            .ok_or_else(|| ConnectError::not_found("member not found"))
    }

    pub(super) fn get_task_as(&self, actor: &Principal, id: &str) -> Result<Task, ConnectError> {
        Self::permit(actor, "projects", false)?;
        self.state
            .tasks
            .iter()
            .find(|task| task.id == id)
            .cloned()
            .ok_or_else(|| ConnectError::not_found("task not found"))
    }
    pub(super) fn get_project_as(
        &self,
        actor: &Principal,
        id: &str,
    ) -> Result<Project, ConnectError> {
        Self::permit(actor, "projects", false)?;
        self.state
            .projects
            .iter()
            .find(|record| record.id == id)
            .cloned()
            .ok_or_else(|| ConnectError::not_found("project not found"))
    }
    pub(super) fn get_board_as(&self, actor: &Principal, id: &str) -> Result<Board, ConnectError> {
        Self::permit(actor, "projects", false)?;
        self.state
            .boards
            .iter()
            .find(|record| record.id == id)
            .cloned()
            .ok_or_else(|| ConnectError::not_found("board not found"))
    }
}
