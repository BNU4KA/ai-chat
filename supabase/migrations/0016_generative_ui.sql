alter table profiles add column generative_ui boolean not null default false;
alter table messages add column ui jsonb;
