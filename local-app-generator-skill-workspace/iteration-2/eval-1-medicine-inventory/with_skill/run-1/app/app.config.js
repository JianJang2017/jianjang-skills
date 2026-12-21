/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 由 scaffold.js 根据 spec.json 生成。
 */
window.APP_CONFIG = {
  "title": "药品库存管理系统",
  "menuGroups": [
    {
      "key": "drug",
      "name": "药品管理",
      "icon": "💊",
      "sort": 10
    },
    {
      "key": "stock",
      "name": "出入库管理",
      "icon": "box",
      "sort": 20
    }
  ],
  "objects": [
    {
      "object_key": "medicine",
      "object_name": "药品信息",
      "description": "药品基本信息、批号、有效期、库存与单价",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "drug_name",
          "label": "药品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "spec",
          "label": "规格",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "expiry_date",
          "label": "有效期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "stock_qty",
          "label": "库存数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "unit_price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [],
      "enable": true,
      "menu": {
        "group": "drug",
        "name": "药品信息",
        "icon": "💊",
        "sort": 10
      },
      "sampleData": [
        {
          "drug_name": "阿莫西林胶囊",
          "spec": "0.25g*24粒",
          "batch_no": "A20260301",
          "expiry_date": "2028-02-28",
          "stock_qty": 120,
          "unit_price": 15.8
        },
        {
          "drug_name": "布洛芬缓释胶囊",
          "spec": "0.3g*20粒",
          "batch_no": "B20260515",
          "expiry_date": "2028-05-14",
          "stock_qty": 80,
          "unit_price": 22.5
        },
        {
          "drug_name": "维生素C片",
          "spec": "0.1g*100片",
          "batch_no": "C20260110",
          "expiry_date": "2027-01-09",
          "stock_qty": 200,
          "unit_price": 6.5
        }
      ],
      "display_field": "drug_name"
    },
    {
      "object_key": "stock_in",
      "object_name": "入库记录",
      "description": "药品入库登记",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "in_no",
          "label": "入库单号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "medicine_id",
          "label": "药品",
          "type": "reference",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false,
          "ref_object": "medicine",
          "ref_display_field": "drug_name",
          "cascade_fields": {
            "spec": "spec",
            "batch_no": "batch_no",
            "unit_price": "unit_price"
          }
        },
        {
          "field_key": "spec",
          "label": "规格",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "quantity",
          "label": "入库数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "unit_price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "amount",
          "label": "金额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": true,
          "formula": "quantity * unit_price"
        },
        {
          "field_key": "in_date",
          "label": "入库日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "supplier",
          "label": "供应商",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "operator",
          "label": "经办人",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [],
      "enable": true,
      "menu": {
        "group": "stock",
        "name": "入库记录",
        "icon": "📥",
        "sort": 10
      },
      "sampleData": [
        {
          "in_no": "RK-20261201-01",
          "medicine_id": 1,
          "spec": "0.25g*24粒",
          "batch_no": "A20260301",
          "quantity": 100,
          "unit_price": 15.8,
          "in_date": "2026-12-01",
          "supplier": "华康医药",
          "operator": "张三"
        }
      ],
      "display_field": "in_no"
    },
    {
      "object_key": "stock_out",
      "object_name": "出库记录",
      "description": "药品出库登记",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "out_no",
          "label": "出库单号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "medicine_id",
          "label": "药品",
          "type": "reference",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false,
          "ref_object": "medicine",
          "ref_display_field": "drug_name",
          "cascade_fields": {
            "spec": "spec",
            "batch_no": "batch_no",
            "unit_price": "unit_price"
          }
        },
        {
          "field_key": "spec",
          "label": "规格",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "quantity",
          "label": "出库数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "unit_price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "amount",
          "label": "金额",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": true,
          "formula": "quantity * unit_price"
        },
        {
          "field_key": "out_date",
          "label": "出库日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "purpose",
          "label": "出库类型",
          "type": "select",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false,
          "options": [
            "销售",
            "领用",
            "报损",
            "退货"
          ]
        },
        {
          "field_key": "operator",
          "label": "经办人",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": true,
          "width": null,
          "readonly": false
        }
      ],
      "rules": [],
      "enable": true,
      "menu": {
        "group": "stock",
        "name": "出库记录",
        "icon": "📤",
        "sort": 20
      },
      "sampleData": [
        {
          "out_no": "CK-20261205-01",
          "medicine_id": 2,
          "spec": "0.3g*20粒",
          "batch_no": "B20260515",
          "quantity": 20,
          "unit_price": 22.5,
          "out_date": "2026-12-05",
          "purpose": "销售",
          "operator": "李四"
        }
      ],
      "display_field": "out_no"
    }
  ]
};
