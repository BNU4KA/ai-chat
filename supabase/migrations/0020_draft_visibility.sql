-- Hide drafts immediately on soft deletion. The API role already filters deleted conversations.
ALTER POLICY owner_access ON document_drafts
  USING (owner_id = NULLIF(current_setting('app.owner_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = document_drafts.conversation_id))
  WITH CHECK (owner_id = NULLIF(current_setting('app.owner_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM conversations c WHERE c.id = document_drafts.conversation_id));
