window.APP_CONFIG = {
  "title": "药品库存管理系统",
  "menuGroups": [
    {
      "key": "drug_mgmt",
      "name": "药品管理",
      "icon": "box",
      "sort": 10
    },
    {
      "key": "stock_flow",
      "name": "出入库管理",
      "icon": "list",
      "sort": 20
    }
  ],
  "objects": [
    {
      "object_key": "drug",
      "object_name": "药品信息",
      "description": "管理药品基本信息、批号、有效期、库存和单价",
      "fields": [
        {
          "field_key": "drug_name",
          "label": "药品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "spec",
          "label": "规格",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "expiry_date",
          "label": "有效期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "stock_qty",
          "label": "库存数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "unit_price",
          "label": "单价",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "drug_mgmt",
        "name": "药品信息",
        "icon": "box",
        "sort": 10
      },
      "sampleData": [
        {
          "drug_name": "阿莫西林胶囊",
          "spec": "0.25g*24粒",
          "batch_no": "A20260301",
          "expiry_date": "2028-02-28",
          "stock_qty": 120,
          "unit_price": 12.5
        },
        {
          "drug_name": "布洛芬缓释胶囊",
          "spec": "0.3g*20粒",
          "batch_no": "B20260515",
          "expiry_date": "2028-05-14",
          "stock_qty": 80,
          "unit_price": 18
        }
      ]
    },
    {
      "object_key": "stock_in",
      "object_name": "入库记录",
      "description": "记录药品入库明细",
      "fields": [
        {
          "field_key": "drug_name",
          "label": "药品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "in_qty",
          "label": "入库数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "unit_price",
          "label": "进价",
          "type": "number",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "in_date",
          "label": "入库日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "supplier",
          "label": "供应商",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "operator",
          "label": "经办人",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "stock_flow",
        "name": "入库记录",
        "icon": "list",
        "sort": 10
      },
      "sampleData": [
        {
          "drug_name": "阿莫西林胶囊",
          "batch_no": "A20260301",
          "in_qty": 120,
          "unit_price": 10,
          "in_date": "2026-12-01",
          "supplier": "华康医药",
          "operator": "admin"
        }
      ]
    },
    {
      "object_key": "stock_out",
      "object_name": "出库记录",
      "description": "记录药品出库明细",
      "fields": [
        {
          "field_key": "drug_name",
          "label": "药品名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "batch_no",
          "label": "批号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "out_qty",
          "label": "出库数量",
          "type": "number",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "out_date",
          "label": "出库日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "out_type",
          "label": "出库类型",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "options": [
            "销售",
            "领用",
            "报损",
            "退货"
          ]
        },
        {
          "field_key": "receiver",
          "label": "领用/客户",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "operator",
          "label": "经办人",
          "type": "text",
          "required": false,
          "show_table": true,
          "width": null
        },
        {
          "field_key": "remark",
          "label": "备注",
          "type": "textarea",
          "required": false,
          "show_table": false,
          "width": null
        }
      ],
      "menu": {
        "group": "stock_flow",
        "name": "出库记录",
        "icon": "file-text",
        "sort": 20
      },
      "sampleData": [
        {
          "drug_name": "布洛芬缓释胶囊",
          "batch_no": "B20260515",
          "out_qty": 10,
          "out_date": "2026-12-05",
          "out_type": "销售",
          "receiver": "门诊药房",
          "operator": "admin"
        }
      ]
    }
  ]
};
