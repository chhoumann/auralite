type TemplateVariables = Record<string, unknown> | Map<string, unknown>;

export function renderTemplate(
	template: string,
	variables: TemplateVariables,
): string {
	const getVariable = (key: string) => {
		if (variables instanceof Map) {
			return variables.get(key);
		}
		return variables[key];
	};

	return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
		const value = getVariable(key);
		if (value == null) return match;
		if (
			typeof value === "string" ||
			typeof value === "number" ||
			typeof value === "boolean" ||
			typeof value === "bigint"
		) {
			return String(value);
		}
		if (typeof value === "object") {
			return JSON.stringify(value) ?? match;
		}
		return match;
	});
}

export function compileTemplate(
	template: string,
): (variables: TemplateVariables) => string {
	return (variables: TemplateVariables) => renderTemplate(template, variables);
}
