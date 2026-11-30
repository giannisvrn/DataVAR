{#
  Raw coordinates are kloppy's normalised system: x, y in [0, 1], y pointing down.
  Our pitch coordinates are metres with the origin at the bottom-left corner and
  y pointing up (mplsoccer's "uefa"/"custom" pitch), 105 x 68 unless the
  provider gives the real size.
#}
{% macro x_m(x, length='105.0') -%}
    ({{ x }} * {{ length }})
{%- endmacro %}

{% macro y_m(y, width='68.0') -%}
    ((1 - {{ y }}) * {{ width }})
{%- endmacro %}

{# Distance in metres from (x, y) to the centre of the goal being attacked. #}
{% macro dist_to_goal(x, y, length='105.0', width='68.0') -%}
    sqrt(power({{ length }} - {{ x }}, 2) + power({{ width }} / 2.0 - {{ y }}, 2))
{%- endmacro %}

{# Inside the penalty area being attacked (16.5 m deep, 40.32 m wide). #}
{% macro in_box(x, y, length='105.0', width='68.0') -%}
    ({{ x }} >= {{ length }} - 16.5 and abs({{ y }} - {{ width }} / 2.0) <= 20.16)
{%- endmacro %}
