alter table profiles alter column generative_ui set default true;

update profiles
set generative_ui = true, version = version + 1, updated_at = now()
where generative_ui = false;
