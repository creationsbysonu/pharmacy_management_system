-- Composite indexes for the common workspace + date/name queries.

create index if not exists sales_workspace_sold_idx
  on public.sales (workspace_id, sold_at desc);

create index if not exists sales_items_workspace_sale_idx
  on public.sales_items (workspace_id, sale_id);

create index if not exists sales_items_workspace_med_idx
  on public.sales_items (workspace_id, med_id);

create index if not exists purchase_workspace_date_idx
  on public.purchase (workspace_id, pur_date desc);

create index if not exists purchase_workspace_med_idx
  on public.purchase (workspace_id, med_id);

create index if not exists meds_workspace_name_idx
  on public.meds (workspace_id, med_name);

create index if not exists customer_workspace_name_idx
  on public.customer (workspace_id, c_fname, c_lname);

create index if not exists workspace_members_user_created_idx
  on public.workspace_members (user_id, created_at);
