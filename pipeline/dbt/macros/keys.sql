{# Our keys: provider-scoped ids, readable in the app and in SQL ("statsbomb:3869685"). #}
{% macro key(provider_col, id_col) -%}
    ({{ provider_col }} || ':' || {{ id_col }})
{%- endmacro %}
