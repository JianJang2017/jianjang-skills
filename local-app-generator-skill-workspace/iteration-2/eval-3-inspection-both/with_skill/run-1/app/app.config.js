/*
 * 应用配置：标题、业务对象、菜单分组、种子数据。
 * 由 scaffold.js 根据 spec.json 生成。
 */
window.APP_CONFIG = {
  "title": "设备巡检记录",
  "menuGroups": [
    {
      "key": "inspection",
      "name": "设备巡检",
      "icon": "calendar",
      "sort": 10
    }
  ],
  "objects": [
    {
      "object_key": "inspection_record",
      "object_name": "巡检记录",
      "description": "记录设备巡检情况",
      "object_type": "main",
      "parent_key": null,
      "fields": [
        {
          "field_key": "device_no",
          "label": "设备编号",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "device_name",
          "label": "设备名称",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "inspection_date",
          "label": "巡检日期",
          "type": "date",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "inspector",
          "label": "巡检人",
          "type": "text",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false
        },
        {
          "field_key": "result",
          "label": "巡检结果",
          "type": "select",
          "required": true,
          "show_table": true,
          "width": null,
          "readonly": false,
          "options": [
            "正常",
            "异常",
            "维修中"
          ]
        },
        {
          "field_key": "issue_desc",
          "label": "问题描述",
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
        "group": "inspection",
        "name": "巡检记录",
        "icon": "list",
        "sort": 10
      },
      "sampleData": [
        {
          "device_no": "EQ-001",
          "device_name": "1号空压机",
          "inspection_date": "2026-12-01",
          "inspector": "张伟",
          "result": "正常",
          "issue_desc": ""
        },
        {
          "device_no": "EQ-002",
          "device_name": "2号冷却塔",
          "inspection_date": "2026-12-02",
          "inspector": "李娜",
          "result": "异常",
          "issue_desc": "风机振动偏大，需安排检修"
        },
        {
          "device_no": "EQ-003",
          "device_name": "配电柜A",
          "inspection_date": "2026-12-03",
          "inspector": "王强",
          "result": "维修中",
          "issue_desc": "断路器跳闸，已联系厂家维修"
        }
      ],
      "display_field": "device_no"
    }
  ]
};
